//! Runs the program's real instructions against the SPL Token program in an in-process bank.
use anchor_lang::prelude::*;
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address, spl_associated_token_account};
use anchor_spl::token::spl_token;
use anchor_spl::token_2022::spl_token_2022;
use anchor_spl::associated_token::get_associated_token_address_with_program_id;
use spl_token_2022::extension::StateWithExtensions;
use jisr_math::{COIN, MAX_WALLET, TOTAL_SUPPLY};
use solana_program_test::*;
use solana_sdk::instruction::Instruction;
use solana_sdk::program_pack::Pack;
use solana_sdk::signature::{Keypair, Signer};
use solana_sdk::transaction::Transaction;

const USD: u64 = 1_000_000;
const M: u64 = 1_000_000 * COIN;

/// A wallet's account for a coin (Token-2022).
fn coin_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &spl_token_2022::id())
}

/// The coin's list of extra accounts for the transfer check.
fn stamp(mint: &Pubkey, owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[jisr_math::STAMP_SEED, mint.as_ref(), owner.as_ref()], &jisr::ID).0
}

fn extra_metas(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[jisr_hook::EXTRA_METAS_SEED, mint.as_ref()], &jisr_hook::ID).0
}

fn hook_entry<'a, 'b, 'c, 'd>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &'d [u8]) -> anchor_lang::solana_program::entrypoint::ProgramResult {
    let accounts: &'c [AccountInfo<'c>] = Box::leak(Box::new(accounts.to_vec()));
    jisr_hook::entry(program_id, accounts, data)
}

/// A wallet-to-wallet transfer of a coin, with the accounts the transfer check needs.
fn coin_transfer(coin: &Coin, from: &Pubkey, to: &Pubkey, owner: &Pubkey, amount: u64) -> Instruction {
    let mut ix = spl_token_2022::instruction::transfer_checked(&spl_token_2022::id(), from, &coin.mint, to, owner, &[], amount, jisr_math::COIN_DECIMALS).unwrap();
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(coin.coin_vault, false));
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(coin.market, false));
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(jisr_hook::ID, false));
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(jisr::ID, false));
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(stamp(&coin.mint, owner), false));
    ix.accounts.push(solana_sdk::instruction::AccountMeta::new_readonly(extra_metas(&coin.mint), false));
    ix
}

/// Anchor wants one lifetime for the account slice and its contents; the test bank passes two.
fn entry<'a, 'b, 'c, 'd>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &'d [u8]) -> anchor_lang::solana_program::entrypoint::ProgramResult {
    let accounts: &'c [AccountInfo<'c>] = Box::leak(Box::new(accounts.to_vec()));
    jisr::entry(program_id, accounts, data)
}

struct Env {
    /// slots between two transactions; HOLD_SLOTS by default, so a wallet's sale is never inside its hold window
    slot_step: u64,
    ctx: ProgramTestContext,
    banks: BanksClient,
    payer: Keypair,
    stable_mint: Pubkey,
    config: Pubkey,
    /// Counts transactions, so that two with the same instructions are still different transactions.
    nonce: u64,
}

struct Coin {
    mint: Pubkey,
    market: Pubkey,
    coin_vault: Pubkey,
    stable_vault: Pubkey,
}

/// What wallets read about a coin: the Token-2022 metadata kept in the coin's own mint.
struct Metadata {
    update_authority: Option<Pubkey>,
    mint: Pubkey,
    name: String,
    symbol: String,
    uri: String,
}

fn parse_metadata(mint_data: &[u8]) -> Option<Metadata> {
    use anchor_spl::token_2022_extensions::spl_token_metadata_interface::state::TokenMetadata;
    use spl_token_2022::extension::BaseStateWithExtensions;
    let state = StateWithExtensions::<spl_token_2022::state::Mint>::unpack(mint_data).unwrap();
    let t = state.get_variable_len_extension::<TokenMetadata>().ok()?;
    let ua: Option<Pubkey> = Option::<anchor_lang::solana_program::pubkey::Pubkey>::from(t.update_authority).map(|k| Pubkey::new_from_array(k.to_bytes()));
    Some(Metadata { update_authority: ua, mint: Pubkey::new_from_array(t.mint.to_bytes()), name: t.name, symbol: t.symbol, uri: t.uri })
}

impl Env {
    async fn new() -> Env {
        let mut pt = ProgramTest::new("jisr", jisr::ID, processor!(entry));
        pt.prefer_bpf(false);
        pt.add_program("jisr_hook", jisr_hook::ID, processor!(hook_entry));
        let ctx = pt.start_with_context().await;
        let (banks, payer) = (ctx.banks_client.clone(), ctx.payer.insecure_clone());
        let stable = Keypair::new();
        let config = Pubkey::find_program_address(&[jisr::CONFIG_SEED], &jisr::ID).0;
        let mut env = Env { slot_step: jisr_math::HOLD_SLOTS, ctx, banks, payer, stable_mint: stable.pubkey(), config, nonce: 0 };
        let rent = env.banks.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
        let payer_pk = env.payer.pubkey();
        let ixs = vec![
            solana_sdk::system_instruction::create_account(&payer_pk, &stable.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::id()),
            spl_token::instruction::initialize_mint2(&spl_token::id(), &stable.pubkey(), &payer_pk, None, 6).unwrap(),
        ];
        env.send(ixs, &[&stable]).await.unwrap();
        env
    }

    async fn send(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) -> std::result::Result<(), BanksClientError> {
        let hash = self.banks.get_latest_blockhash().await.unwrap();
        // The test bank answers a repeated transaction with the result of the first one. This test sends the
        // same instruction before and after a change and expects different results, so every transaction
        // carries a tiny self-transfer of a different amount to make it unique.
        self.nonce += 1;
        let mut ixs = ixs;
        ixs.push(solana_sdk::system_instruction::transfer(&self.payer.pubkey(), &self.payer.pubkey(), self.nonce));
        let mut all: Vec<&Keypair> = vec![&self.payer];
        all.extend_from_slice(signers);
        let tx = Transaction::new_signed_with_payer(&ixs, Some(&self.payer.pubkey()), &all, hash);
        let out = self.banks.process_transaction(tx).await;
        // every transaction lands in its own slot, as on a real network between separate users
        let mut clock: Clock = self.banks.get_sysvar().await.unwrap();
        clock.slot += self.slot_step;
        self.ctx.set_sysvar(&clock);
        out
    }

    /// A wallet with SOL for fees and `dollars` of the stablecoin.
    async fn user(&mut self, dollars: u64) -> Keypair {
        let kp = Keypair::new();
        let payer = self.payer.pubkey();
        let ata = get_associated_token_address(&kp.pubkey(), &self.stable_mint);
        let ixs = vec![
            solana_sdk::system_instruction::transfer(&payer, &kp.pubkey(), 1_000_000_000),
            spl_associated_token_account::instruction::create_associated_token_account(&payer, &kp.pubkey(), &self.stable_mint, &spl_token::id()),
            spl_token::instruction::mint_to(&spl_token::id(), &self.stable_mint, &ata, &payer, &[], dollars * USD).unwrap(),
        ];
        self.send(ixs, &[]).await.unwrap();
        kp
    }

    async fn initialize(&mut self, admin: &Keypair, platform_wallet: Pubkey) {
        let ix = Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::Initialize { admin: admin.pubkey(), config: self.config, stable_mint: self.stable_mint, system_program: solana_sdk::system_program::id() }.to_account_metas(None),
            data: jisr::instruction::Initialize { platform_wallet }.data(),
        };
        self.send(vec![ix], &[admin]).await.unwrap();
    }

    async fn create_coin(&mut self, creator: &Keypair, name: &str, symbol: &str) -> std::result::Result<Coin, BanksClientError> {
        self.create_coin_with(creator, name, symbol, Some("https://meta.example/coin")).await
    }

    async fn create_coin_with(&mut self, creator: &Keypair, name: &str, symbol: &str, metadata_uri: Option<&str>) -> std::result::Result<Coin, BanksClientError> {
        let cfg: jisr::Config = self.load(self.config).await;
        let mint = Pubkey::find_program_address(&[jisr::COIN_SEED, &cfg.coin_count.to_le_bytes()], &jisr::ID).0;
        let market = Pubkey::find_program_address(&[jisr::MARKET_SEED, mint.as_ref()], &jisr::ID).0;
        let coin = Coin { mint, market, coin_vault: coin_ata(&market, &mint), stable_vault: get_associated_token_address(&market, &self.stable_mint) };
        let ix = Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::CreateCoin {
                creator: creator.pubkey(), config: self.config, stable_mint: self.stable_mint, coin_mint: mint, market,
                coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
                token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), associated_token_program: spl_associated_token_account::id(), system_program: solana_sdk::system_program::id(),
                hook_program: jisr_hook::ID, extra_metas: extra_metas(&mint),
            }.to_account_metas(None),
            data: jisr::instruction::CreateCoin { name: name.into(), symbol: symbol.into(), uri: "".into(), metadata_uri: metadata_uri.map(|link| link.to_string()) }.data(),
        };
        self.send(vec![ix], &[creator]).await.map(|_| coin)
    }

    async fn buy(&mut self, coin: &Coin, buyer: &Keypair, coins_out: u64, max_in: u64) -> std::result::Result<(), BanksClientError> {
        let buyer_coin = coin_ata(&buyer.pubkey(), &coin.mint);
        let mut ixs = vec![];
        if self.banks.get_account(buyer_coin).await.unwrap().is_none() {
            ixs.push(spl_associated_token_account::instruction::create_associated_token_account(&self.payer.pubkey(), &buyer.pubkey(), &coin.mint, &spl_token_2022::id()));
        }
        ixs.push(self.buy_ix(coin, buyer, coins_out, max_in));
        self.send(ixs, &[buyer]).await
    }

    fn buy_ix(&self, coin: &Coin, buyer: &Keypair, coins_out: u64, max_in: u64) -> Instruction {
        let buyer_coin = coin_ata(&buyer.pubkey(), &coin.mint);
        Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::Buy {
                buyer: buyer.pubkey(), config: self.config, market: coin.market, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
                buyer_stable: get_associated_token_address(&buyer.pubkey(), &self.stable_mint), buyer_coin, token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &buyer.pubkey()), jisr_program: jisr::ID, vault_stamp: stamp(&coin.mint, &coin.market), system_program: solana_sdk::system_program::id(), }.to_account_metas(None),
            data: jisr::instruction::Buy { coins_out, max_stable_in: max_in }.data(),
        }
    }

    async fn sell_to(&mut self, coin: &Coin, seller: &Keypair, coins_in: u64, min_out: u64, recipient_stable: Pubkey) -> std::result::Result<(), BanksClientError> {
        let ix = self.sell_ix(coin, seller, coins_in, min_out, recipient_stable);
        self.send(vec![ix], &[seller]).await
    }

    fn sell_ix(&self, coin: &Coin, seller: &Keypair, coins_in: u64, min_out: u64, recipient_stable: Pubkey) -> Instruction {
        Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::Sell {
                seller: seller.pubkey(), config: self.config, market: coin.market, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
                seller_coin: coin_ata(&seller.pubkey(), &coin.mint), recipient_stable, token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &seller.pubkey()), jisr_program: jisr::ID, }.to_account_metas(None),
            data: jisr::instruction::Sell { coins_in, min_stable_out: min_out }.data(),
        }
    }

    async fn sell(&mut self, coin: &Coin, seller: &Keypair, coins_in: u64) -> std::result::Result<(), BanksClientError> {
        let to = get_associated_token_address(&seller.pubkey(), &self.stable_mint);
        self.sell_to(coin, seller, coins_in, 0, to).await
    }

    /// Move the bank's clock forward.
    async fn warp_secs(&mut self, secs: i64) {
        let mut clock: Clock = self.banks.get_sysvar().await.unwrap();
        clock.unix_timestamp += secs;
        self.ctx.set_sysvar(&clock);
    }

    async fn load<T: AccountDeserialize>(&mut self, key: Pubkey) -> T {
        let acc = self.banks.get_account(key).await.unwrap().expect("account exists");
        T::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }

    async fn tokens(&mut self, account: Pubkey) -> u64 {
        match self.banks.get_account(account).await.unwrap() {
            Some(a) => u64::from_le_bytes(a.data[64..72].try_into().unwrap()), // the same place in SPL Token and Token-2022 accounts
            None => 0,
        }
    }

    async fn stable_of(&mut self, wallet: &Pubkey) -> u64 {
        let mint = self.stable_mint;
        self.tokens(get_associated_token_address(wallet, &mint)).await
    }

    /// The vault must hold everything the market owes, and the floor reserve must cover every coin.
    async fn check(&mut self, coin: &Coin) -> jisr::Market {
        let m: jisr::Market = self.load(coin.market).await;
        let math = m.math();
        assert!(self.tokens(coin.stable_vault).await >= math.accounted().unwrap(), "vault holds less than the market owes");
        assert!(math.floor_reserve >= math.floor_liability().unwrap(), "floor reserve cannot buy back every coin");
        assert_eq!(TOTAL_SUPPLY - self.tokens(coin.coin_vault).await, math.outstanding());
        m
    }
}

#[tokio::test]
async fn full_lifecycle_of_a_coin() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = env.user(0).await;
    let creator = env.user(0).await;
    let alice = env.user(10_000).await;
    let bob = env.user(10_000).await;
    env.initialize(&admin, platform.pubkey()).await;

    // Launch: whole supply in the vault, nobody can mint more, nobody can freeze, creator holds nothing.
    let coin = env.create_coin(&creator, "Camel Cash", "HUMP").await.unwrap();
    assert_eq!(env.tokens(coin.coin_vault).await, TOTAL_SUPPLY);
    let mint_acc = env.banks.get_account(coin.mint).await.unwrap().unwrap();
    let mint = StateWithExtensions::<spl_token_2022::state::Mint>::unpack(&mint_acc.data).unwrap().base;
    assert!(mint.mint_authority.is_none(), "mint authority must be removed");
    assert!(mint.freeze_authority.is_none(), "there must be no freeze authority");
    assert_eq!(mint.supply, TOTAL_SUPPLY);
    assert_eq!(env.tokens(coin_ata(&creator.pubkey(), &coin.mint)).await, 0);
    let vault_acc = env.banks.get_account(coin.stable_vault).await.unwrap().unwrap();
    assert_eq!(spl_token::state::Account::unpack(&vault_acc.data).unwrap().owner, coin.market, "the vault belongs to the market PDA");
    assert!(env.create_coin(&creator, "x", "HUMP").await.is_err(), "a one-letter name is refused");

    // What wallets and explorers read: the name, the ticker and the link, written once and unchangeable.
    let meta = parse_metadata(&env.banks.get_account(coin.mint).await.unwrap().unwrap().data).expect("the coin carries its metadata");
    assert_eq!((meta.name.as_str(), meta.symbol.as_str(), meta.uri.as_str()), ("Camel Cash", "HUMP", "https://meta.example/coin"));
    assert_eq!(meta.mint, coin.mint);
    assert_eq!(meta.update_authority, None, "nobody can edit the metadata");
    let long_link = "x".repeat(201);
    assert!(env.create_coin_with(&creator, "Long Link", "LINK", Some(&long_link)).await.is_err(), "a metadata link over 200 bytes is refused");
    // a coin may have an empty link, and the longest name and ticker fit
    let plain = env.create_coin_with(&creator, &"N".repeat(32), &"T".repeat(10), Some("")).await.unwrap();
    let plain_meta = parse_metadata(&env.banks.get_account(plain.mint).await.unwrap().unwrap().data).unwrap();
    assert_eq!((plain_meta.name, plain_meta.symbol, plain_meta.uri.as_str()), ("N".repeat(32), "T".repeat(10), ""));
    // A launch can ask for no wallet metadata at all. The coin is a normal coin: fixed supply, no mint authority, and it trades.
    let bare = env.create_coin_with(&creator, "Bare Coin", "BARE", None).await.unwrap();
    assert!(parse_metadata(&env.banks.get_account(bare.mint).await.unwrap().unwrap().data).is_none(), "no metadata was written");
    let bare_mint_acc = env.banks.get_account(bare.mint).await.unwrap().unwrap();
    let bare_mint = StateWithExtensions::<spl_token_2022::state::Mint>::unpack(&bare_mint_acc.data).unwrap().base;
    assert!(bare_mint.mint_authority.is_none() && bare_mint.supply == TOTAL_SUPPLY);
    let carol = env.user(1_000).await;
    env.buy(&bare, &carol, M, u64::MAX).await.unwrap();
    env.sell(&bare, &carol, M).await.unwrap();
    env.check(&bare).await;

    // $1,000 buys 9.875M coins (1.25% fee); a later buyer pays the same; selling back returns $975.16.
    let coins = 9_875_000 * COIN;
    assert!(env.buy(&coin, &alice, coins, 999 * USD).await.is_err(), "price limit is enforced");
    env.buy(&coin, &alice, coins, 1000 * USD).await.unwrap();
    assert_eq!(env.stable_of(&alice.pubkey()).await, 9_000 * USD);
    assert_eq!(env.tokens(coin_ata(&alice.pubkey(), &coin.mint)).await, coins);
    let m = env.check(&coin).await;
    assert_eq!((m.floor_reserve, m.creator_fees, m.platform_fees), (992 * USD, 3 * USD, 5 * USD));
    env.buy(&coin, &bob, coins, 1000 * USD).await.unwrap();
    assert_eq!(env.stable_of(&bob.pubkey()).await, 9_000 * USD);
    let alice_stable = get_associated_token_address(&alice.pubkey(), &env.stable_mint);
    assert!(env.sell_to(&coin, &alice, coins, 976 * USD, alice_stable).await.is_err(), "minimum payout is enforced");
    env.sell(&coin, &alice, coins).await.unwrap();
    assert_eq!(env.stable_of(&alice.pubkey()).await, 9_000 * USD + 975_156_250);
    env.check(&coin).await;

    // The 2.5% wallet limit.
    assert!(env.buy(&coin, &alice, MAX_WALLET + 1, u64::MAX).await.is_err(), "more than 2.5% is refused");
    env.buy(&coin, &alice, MAX_WALLET, u64::MAX).await.unwrap();
    assert!(env.buy(&coin, &alice, 1, u64::MAX).await.is_err(), "a full wallet cannot buy more");
    env.check(&coin).await;

    // Fees: anyone can trigger, only the creator and the platform wallet can be paid.
    let m = env.check(&coin).await;
    let (creator_owed, platform_owed) = (m.creator_fees, m.platform_fees);
    assert!(creator_owed > 0 && platform_owed > 0);
    let claim = |to: Pubkey, env: &Env| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::ClaimCreatorFees { config: env.config, market: coin.market, stable_vault: coin.stable_vault, creator_stable: to, token_program: spl_token::id() }.to_account_metas(None),
        data: jisr::instruction::ClaimCreatorFees {}.data(),
    };
    let sweep = |to: Pubkey, env: &Env| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::SweepPlatformFees { config: env.config, market: coin.market, stable_vault: coin.stable_vault, platform_stable: to, token_program: spl_token::id() }.to_account_metas(None),
        data: jisr::instruction::SweepPlatformFees {}.data(),
    };
    let bob_stable = get_associated_token_address(&bob.pubkey(), &env.stable_mint);
    let creator_stable = get_associated_token_address(&creator.pubkey(), &env.stable_mint);
    let platform_stable = get_associated_token_address(&platform.pubkey(), &env.stable_mint);
    let ix = claim(bob_stable, &env);
    assert!(env.send(vec![ix], &[]).await.is_err(), "creator fees cannot be sent to someone else");
    let ix = sweep(bob_stable, &env);
    assert!(env.send(vec![ix], &[]).await.is_err(), "platform fees cannot be sent to someone else");
    let ix = claim(creator_stable, &env);
    env.send(vec![ix], &[]).await.unwrap();
    let ix = sweep(platform_stable, &env);
    env.send(vec![ix], &[]).await.unwrap();
    assert_eq!(env.stable_of(&creator.pubkey()).await, creator_owed);
    assert_eq!(env.stable_of(&platform.pubkey()).await, platform_owed);
    let m = env.check(&coin).await;
    assert_eq!((m.creator_fees, m.platform_fees), (0, 0));

    // The admin can change the platform wallet; nobody else can.
    let set = |signer: Pubkey, new_wallet: Pubkey, env: &Env| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::AdminOnly { admin: signer, config: env.config }.to_account_metas(None),
        data: jisr::instruction::SetPlatformWallet { new_wallet }.data(),
    };
    let ix = set(bob.pubkey(), bob.pubkey(), &env);
    assert!(env.send(vec![ix], &[&bob]).await.is_err(), "a stranger cannot change the platform wallet");
    let ix = set(admin.pubkey(), bob.pubkey(), &env);
    env.send(vec![ix], &[&admin]).await.unwrap();
    let cfg: jisr::Config = env.load(env.config).await;
    assert_eq!(cfg.platform_wallet, bob.pubkey());
    env.buy(&coin, &bob, M, u64::MAX).await.unwrap();
    let ix = sweep(platform_stable, &env);
    assert!(env.send(vec![ix], &[]).await.is_err(), "the old platform wallet is no longer paid");
    let before = env.stable_of(&bob.pubkey()).await;
    let ix = sweep(bob_stable, &env);
    env.send(vec![ix], &[]).await.unwrap();
    assert!(env.stable_of(&bob.pubkey()).await > before);

    // Handing the admin role on takes two steps.
    let ix = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::AdminOnly { admin: admin.pubkey(), config: env.config }.to_account_metas(None),
        data: jisr::instruction::ProposeAdmin { new_admin: alice.pubkey() }.data(),
    };
    env.send(vec![ix], &[&admin]).await.unwrap();
    let accept = |who: Pubkey, env: &Env| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::AcceptAdmin { new_admin: who, config: env.config }.to_account_metas(None),
        data: jisr::instruction::AcceptAdmin {}.data(),
    };
    let ix = accept(bob.pubkey(), &env);
    assert!(env.send(vec![ix], &[&bob]).await.is_err(), "only the named admin can accept");
    let ix = accept(alice.pubkey(), &env);
    env.send(vec![ix], &[&alice]).await.unwrap();
    let cfg: jisr::Config = env.load(env.config).await;
    assert_eq!(cfg.admin, alice.pubkey());

    // Setup cannot be run twice.
    let ix = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::Initialize { admin: bob.pubkey(), config: env.config, stable_mint: env.stable_mint, system_program: solana_sdk::system_program::id() }.to_account_metas(None),
        data: jisr::instruction::Initialize { platform_wallet: bob.pubkey() }.data(),
    };
    assert!(env.send(vec![ix], &[&bob]).await.is_err(), "initialize runs once");
}

#[tokio::test]
async fn graduation_rising_floor_and_everyone_exits() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = env.user(0).await;
    let creator = env.user(0).await;
    env.initialize(&admin, platform.pubkey()).await;
    let coin = env.create_coin(&creator, "Karak Chai", "KARAK").await.unwrap();
    // a second coin gets its own mint, market and vaults
    let other = env.create_coin(&creator, "Moon Falcon", "FALCN").await.unwrap();
    assert_ne!(coin.mint, other.mint);
    assert_ne!(coin.stable_vault, other.stable_vault);

    // 32 wallets buy 25M each: the sale sells out.
    let mut users = vec![];
    for _ in 0..36 {
        users.push(env.user(100_000).await);
    }
    for u in users.iter().take(32) {
        env.buy(&coin, u, MAX_WALLET, u64::MAX).await.unwrap();
    }
    let m = env.check(&coin).await;
    assert!(m.graduated);
    assert_eq!(m.floor_price * 10_000 / m.sale_price, 10_045, "the fees kept during the sale lift the floor about 0.46%");
    let other_m: jisr::Market = env.load(other.market).await;
    assert_eq!(other_m.floor_out, 0, "the other coin is untouched");

    // Coins above the floor: the price rises, then falls back to the floor and stops there.
    let floor = m.floor_price;
    for u in users.iter().skip(32).take(3) {
        env.buy(&coin, u, 20 * M, u64::MAX).await.unwrap();
    }
    let m = env.check(&coin).await;
    assert_eq!(m.curve_out, 60 * M);
    assert!(m.math().current_price().unwrap() > m.floor_price);
    for u in users.iter().skip(32).take(3) {
        env.sell(&coin, u, 20 * M).await.unwrap();
    }
    let m = env.check(&coin).await;
    assert_eq!(m.curve_out, 0);
    assert_eq!(m.math().current_price().unwrap(), m.floor_price);
    assert!(m.floor_price > floor, "trading lifted the floor");

    // A gift sent straight to the vault becomes floor reserve.
    let floor = m.floor_price;
    let gift = spl_token::instruction::transfer(&spl_token::id(), &get_associated_token_address(&users[35].pubkey(), &env.stable_mint), &coin.stable_vault, &users[35].pubkey(), &[], 8_000 * USD).unwrap();
    env.send(vec![gift], &[&users[35]]).await.unwrap();
    let ix = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::Reinforce { config: env.config, market: coin.market, stable_vault: coin.stable_vault }.to_account_metas(None),
        data: jisr::instruction::Reinforce {}.data(),
    };
    env.send(vec![ix], &[]).await.unwrap();
    let m = env.check(&coin).await;
    assert!(m.floor_price > floor);

    // Everyone leaves at the raised floor; every sale succeeds and pays more than the sale price did.
    let payout_at_sale_price = 2_500 * USD * 95 / 100;
    for u in users.iter().take(32) {
        let before = env.stable_of(&u.pubkey()).await;
        env.sell(&coin, u, MAX_WALLET).await.unwrap();
        assert!(env.stable_of(&u.pubkey()).await - before > payout_at_sale_price);
        env.check(&coin).await;
    }
    let m = env.check(&coin).await;
    assert_eq!(m.math().outstanding(), 0);
    assert_eq!(env.tokens(coin.coin_vault).await, TOTAL_SUPPLY);
}

/// Anyone can create a token account for any owner. A stranger who creates the next market's stablecoin
/// account before the coin is launched must not be able to block the launch.
#[tokio::test]
async fn a_vault_made_in_advance_cannot_block_a_launch() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = env.user(0).await;
    let creator = env.user(0).await;
    let stranger = env.user(100).await;
    env.initialize(&admin, platform.pubkey()).await;

    // the stranger creates the vault of coin number 0 before that coin exists, and puts $5 in it
    let mint = Pubkey::find_program_address(&[jisr::COIN_SEED, &0u64.to_le_bytes()], &jisr::ID).0;
    let market = Pubkey::find_program_address(&[jisr::MARKET_SEED, mint.as_ref()], &jisr::ID).0;
    let vault = get_associated_token_address(&market, &env.stable_mint);
    let stranger_stable = get_associated_token_address(&stranger.pubkey(), &env.stable_mint);
    let ixs = vec![
        spl_associated_token_account::instruction::create_associated_token_account(&stranger.pubkey(), &market, &env.stable_mint, &spl_token::id()),
        spl_token::instruction::transfer(&spl_token::id(), &stranger_stable, &vault, &stranger.pubkey(), &[], 5 * USD).unwrap(),
    ];
    env.send(ixs, &[&stranger]).await.unwrap();
    assert_eq!(env.tokens(vault).await, 5 * USD);

    // the launch still works, and the account is the market's and nobody else's
    let coin = env.create_coin(&creator, "Camel Cash", "HUMP").await.unwrap();
    assert_eq!(coin.stable_vault, vault);
    let acc = env.banks.get_account(vault).await.unwrap().unwrap();
    let state = spl_token::state::Account::unpack(&acc.data).unwrap();
    assert_eq!(state.owner, coin.market, "the vault belongs to the market PDA");
    assert!(state.delegate.is_none() && state.close_authority.is_none(), "nobody else has any right over the vault");
    let m = env.check(&coin).await;
    assert_eq!(m.floor_reserve, 0, "money that was there before the launch is not counted until reinforce");

    // the $5 can only become floor reserve
    let ix = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::Reinforce { config: env.config, market: coin.market, stable_vault: coin.stable_vault }.to_account_metas(None),
        data: jisr::instruction::Reinforce {}.data(),
    };
    env.send(vec![ix], &[]).await.unwrap();
    let m = env.check(&coin).await;
    assert_eq!(m.floor_reserve, 5 * USD);

    // and the coin trades as usual: $1,000 buys 9.875M coins and they sell back for $975.16
    let alice = env.user(10_000).await;
    env.buy(&coin, &alice, 9_875_000 * COIN, 1000 * USD).await.unwrap();
    env.sell(&coin, &alice, 9_875_000 * COIN).await.unwrap();
    assert_eq!(env.stable_of(&alice.pubkey()).await, 9_000 * USD + 975_156_250);
    let m = env.check(&coin).await;
    assert_eq!(m.floor_reserve, 5 * USD + 8_943_750, "the gift plus the 0.45% of both trades");

    // the next coin, with no account made in advance, launches too
    let next = env.create_coin(&creator, "Second Coin", "TWO").await.unwrap();
    assert_ne!(next.stable_vault, vault);
}

fn protection_address(coin: &Coin, owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[jisr::PROTECT_SEED, coin.market.as_ref(), owner.as_ref()], &jisr::ID).0
}

/// Optional protection (draft proposal): part of a buy above the sale is set aside in the buyer's name
/// and comes back, with no fee, when the buyer sells.
#[tokio::test]
async fn protected_buy_sets_money_aside_and_returns_it_on_the_sale() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = env.user(0).await;
    let creator = env.user(0).await;
    env.initialize(&admin, platform.pubkey()).await;
    let coin = env.create_coin(&creator, "Karak Chai", "KARAK").await.unwrap();
    let mut users = vec![];
    for _ in 0..34 {
        users.push(env.user(100_000).await);
    }
    for u in users.iter().take(32) {
        env.buy(&coin, u, MAX_WALLET, u64::MAX).await.unwrap();
    }
    let (a, b) = (&users[32], &users[33]);
    let buyer_coin = coin_ata(&a.pubkey(), &coin.mint);
    let create_ata = spl_associated_token_account::instruction::create_associated_token_account(&env.payer.pubkey(), &a.pubkey(), &coin.mint, &spl_token_2022::id());
    let protection = protection_address(&coin, &a.pubkey());
    let (config, stable_mint) = (env.config, env.stable_mint);
    let buy_ix = |bps: u64| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::BuyProtected {
            buyer: a.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            buyer_stable: get_associated_token_address(&a.pubkey(), &stable_mint), buyer_coin, token_program: spl_token::id(), system_program: solana_sdk::system_program::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, vault_stamp: stamp(&coin.mint, &coin.market), }.to_account_metas(None),
        data: jisr::instruction::BuyProtected { coins_out: 4 * M, protect_bps: bps, max_stable_in: u64::MAX }.data(),
    };
    let bad = buy_ix(4_000);
    assert!(env.send(vec![create_ata.clone(), bad], &[a]).await.is_err(), "only 0, 30, 50 or 70%");
    let before_m: jisr::Market = env.load(coin.market).await;
    let (_, expect_kept) = before_m.math().quote_buy_protected(4 * M, 7_000).unwrap();
    let ix = buy_ix(7_000);
    env.send(vec![create_ata, ix], &[a]).await.unwrap();
    let p: jisr::Protection = env.load(protection).await;
    assert_eq!(p.amount, expect_kept);
    assert!(p.amount > 0);
    let m = env.check(&coin).await;
    assert_eq!(m.protected_total, expect_kept);

    // past the 2.5% limit: a protected buy may, a plain buy may not
    let big = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::BuyProtected {
            buyer: a.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            buyer_stable: get_associated_token_address(&a.pubkey(), &stable_mint), buyer_coin, token_program: spl_token::id(), system_program: solana_sdk::system_program::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, vault_stamp: stamp(&coin.mint, &coin.market), }.to_account_metas(None),
        data: jisr::instruction::BuyProtected { coins_out: MAX_WALLET, protect_bps: 3_000, max_stable_in: u64::MAX }.data(),
    };
    assert!(env.buy(&coin, a, M, u64::MAX).await.is_ok(), "a plain buy within the limit");
    env.send(vec![big], &[a]).await.unwrap();
    assert!(env.tokens(buyer_coin).await > MAX_WALLET, "a protected buy passed the 2.5% limit");
    assert!(env.buy(&coin, a, M, u64::MAX).await.is_err(), "a plain buy on top of that is refused");
    let give_back = env.tokens(buyer_coin).await - 4 * M;
    let sell_extra = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::Sell {
            seller: a.pubkey(), config, market: coin.market, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            seller_coin: buyer_coin, recipient_stable: get_associated_token_address(&a.pubkey(), &stable_mint), token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, }.to_account_metas(None),
        data: jisr::instruction::Sell { coins_in: give_back, min_stable_out: 0 }.data(),
    };
    env.send(vec![sell_extra], &[a]).await.unwrap();
    let m: jisr::Market = env.load(coin.market).await;
    let expect_kept = env.load::<jisr::Protection>(protection).await.amount;
    let _ = m;

    // a quarter of the coins brings back a quarter of the set-aside money
    let sell_ix = |coins: u64| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::SellProtected {
            seller: a.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            seller_coin: buyer_coin, recipient_stable: get_associated_token_address(&a.pubkey(), &stable_mint), token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, }.to_account_metas(None),
        data: jisr::instruction::SellProtected { coins_in: coins, min_stable_out: 0 }.data(),
    };
    let net = m.math().quote_sell(M).unwrap().net;
    let before = env.stable_of(&a.pubkey()).await;
    let ix = sell_ix(M);
    env.send(vec![ix], &[a]).await.unwrap();
    assert_eq!(env.stable_of(&a.pubkey()).await - before, net + expect_kept / 4);
    env.check(&coin).await;

    // move the rest away, then reclaim what is left
    let give = coin_transfer(&coin, &buyer_coin, &coin_ata(&b.pubkey(), &coin.mint), &a.pubkey(), 3 * M);
    let create_b = spl_associated_token_account::instruction::create_associated_token_account(&env.payer.pubkey(), &b.pubkey(), &coin.mint, &spl_token_2022::id());
    let reclaim = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::ReclaimProtection {
            owner: a.pubkey(), config, market: coin.market, protection, owner_coin: buyer_coin, stable_vault: coin.stable_vault,
            recipient_stable: get_associated_token_address(&a.pubkey(), &stable_mint), token_program: spl_token::id(), coin_token_program: spl_token_2022::id(),
        }.to_account_metas(None),
        data: jisr::instruction::ReclaimProtection {}.data(),
    };
    assert!(env.send(vec![reclaim.clone()], &[a]).await.is_err(), "not while still holding coins");
    env.send(vec![create_b, give], &[a]).await.unwrap();
    let left = expect_kept - expect_kept / 4;
    let before = env.stable_of(&a.pubkey()).await;
    env.send(vec![reclaim], &[a]).await.unwrap();
    assert_eq!(env.stable_of(&a.pubkey()).await - before, left);
    let m = env.check(&coin).await;
    assert_eq!(m.protected_total, 0);
    assert!(env.banks.get_account(protection).await.unwrap().is_none(), "the emptied protection account is closed and its rent returned");
}

/// The transfer check: coins sent between wallets go only to a wallet's main account, and the receiver
/// may hold at most 2.5% afterwards. Buys and sells are not affected.
#[tokio::test]
async fn transfers_between_wallets_keep_the_wallet_limit() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let creator = env.user(0).await;
    let coin = env.create_coin(&creator, "Hook Coin", "HOOK").await.unwrap();
    let a = env.user(10_000).await;
    let b = env.user(10_000).await;
    env.buy(&coin, &a, 20 * M, u64::MAX).await.unwrap();
    env.buy(&coin, &b, 20 * M, u64::MAX).await.unwrap();
    let (a_coin, b_coin) = (coin_ata(&a.pubkey(), &coin.mint), coin_ata(&b.pubkey(), &coin.mint));

    // within the limit: 5M moves, b holds 25M
    env.send(vec![coin_transfer(&coin, &a_coin, &b_coin, &a.pubkey(), 5 * M)], &[&a]).await.unwrap();
    assert_eq!(env.tokens(b_coin).await, MAX_WALLET);
    // one coin more would take b past 2.5%
    assert!(env.send(vec![coin_transfer(&coin, &a_coin, &b_coin, &a.pubkey(), COIN)], &[&a]).await.is_err(), "a transfer past the limit is refused");

    // a second account of the same wallet cannot receive coins (the trick the devnet attack used)
    let second = Keypair::new();
    let rent = env.banks.get_rent().await.unwrap().minimum_balance(400);
    let size = spl_token_2022::extension::ExtensionType::try_calculate_account_len::<spl_token_2022::state::Account>(&[spl_token_2022::extension::ExtensionType::TransferHookAccount]).unwrap();
    let p = env.payer.pubkey();
    env.send(vec![
        solana_sdk::system_instruction::create_account(&p, &second.pubkey(), rent, size as u64, &spl_token_2022::id()),
        spl_token_2022::instruction::initialize_account3(&spl_token_2022::id(), &second.pubkey(), &coin.mint, &b.pubkey()).unwrap(),
    ], &[&second]).await.unwrap();
    assert!(env.send(vec![coin_transfer(&coin, &b_coin, &second.pubkey(), &b.pubkey(), M)], &[&b]).await.is_err(), "coins cannot go to a second account");

    // buys and sells still work, and everyone can leave
    env.sell(&coin, &a, 15 * M).await.unwrap();
    env.sell(&coin, &b, MAX_WALLET).await.unwrap();
    let m = env.check(&coin).await;
    assert_eq!(m.math().outstanding(), 0);
}

/// Launch rules for the creator's own wallet: 5% of supply at most (protected buys included), nothing sold
/// or moved for 30 days, then 3% of what it bought unlocks each day, all of it on day 64; moving coins to
/// another wallet stays blocked until day 64.
#[tokio::test]
async fn creator_wallet_is_capped_locked_and_unlocked_evenly() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let creator = env.user(1_000_000).await;
    let coin = env.create_coin(&creator, "Rule Coin", "RULE").await.unwrap();
    let m: jisr::Market = env.load(coin.market).await;
    let raw = env.banks.get_account(coin.market).await.unwrap().unwrap().data;
    assert_eq!(jisr_hook::creator_of(&raw).unwrap(), (creator.pubkey(), m.launched_at), "the hook reads the market's own layout");

    // the creator buys 2.5%, everyone else fills the sale
    env.buy(&coin, &creator, MAX_WALLET, u64::MAX).await.unwrap();
    for _ in 0..31 {
        let u = env.user(100_000).await;
        env.buy(&coin, &u, MAX_WALLET, u64::MAX).await.unwrap();
    }
    // above the sale, a protected buy may pass 2.5% but the creator stops at 5%
    let creator_coin = coin_ata(&creator.pubkey(), &coin.mint);
    let protection = protection_address(&coin, &creator.pubkey());
    let (config, stable_mint) = (env.config, env.stable_mint);
    let protected = |coins_out: u64| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::BuyProtected {
            buyer: creator.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            buyer_stable: get_associated_token_address(&creator.pubkey(), &stable_mint), buyer_coin: creator_coin, token_program: spl_token::id(), system_program: solana_sdk::system_program::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &creator.pubkey()), jisr_program: jisr::ID, vault_stamp: stamp(&coin.mint, &coin.market), }.to_account_metas(None),
        data: jisr::instruction::BuyProtected { coins_out, protect_bps: 3_000, max_stable_in: u64::MAX }.data(),
    };
    assert!(env.send(vec![protected(MAX_WALLET + COIN)], &[&creator]).await.is_err(), "past 5% is refused");
    env.send(vec![protected(MAX_WALLET)], &[&creator]).await.unwrap();
    let cap = jisr_math::CREATOR_MAX;
    assert_eq!(env.tokens(creator_coin).await, cap);
    let m: jisr::Market = env.load(coin.market).await;
    assert_eq!(m.creator_bought, cap);

    // anyone else trades and moves coins as before; the creator neither sells nor moves
    let other = env.user(10_000).await;
    env.buy(&coin, &other, M, u64::MAX).await.unwrap();
    let other_coin = coin_ata(&other.pubkey(), &coin.mint);
    assert!(env.sell(&coin, &creator, COIN).await.is_err(), "no sale in the first 30 days");
    assert!(env.send(vec![coin_transfer(&coin, &creator_coin, &other_coin, &creator.pubkey(), COIN)], &[&creator]).await.is_err(), "no transfer in the first 30 days");

    // day 40 (ten full days after the lock): 30% of what was bought may be sold, not one coin more
    let day = 86_400;
    env.warp_secs(40 * day + 60).await;
    env.sell(&coin, &creator, cap * 30 / 100).await.unwrap();
    assert!(env.sell(&coin, &creator, COIN).await.is_err(), "nothing past the unlocked share");
    assert!(env.send(vec![coin_transfer(&coin, &creator_coin, &other_coin, &creator.pubkey(), COIN)], &[&creator]).await.is_err(), "still no transfer before day 64");
    env.buy(&coin, &other, M, u64::MAX).await.unwrap();
    env.sell(&coin, &other, M).await.unwrap();

    // day 64: free
    env.warp_secs(24 * day).await;
    env.send(vec![coin_transfer(&coin, &creator_coin, &other_coin, &creator.pubkey(), COIN)], &[&creator]).await.unwrap();
    let rest = env.tokens(creator_coin).await;
    env.sell(&coin, &creator, rest).await.unwrap();
    env.check(&coin).await;
}

/// R-20: a wallet that bought cannot sell or send that coin for HOLD_SLOTS slots (the sandwich's back leg, from the
/// same wallet or moved to a second wallet first), in the buy's own transaction or in the next slots. After it, both work.
#[tokio::test]
async fn no_sell_or_send_in_the_slot_of_a_buy() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let creator = env.user(0).await;
    let coin = env.create_coin(&creator, "Slot Coin", "SLOT").await.unwrap();
    let a = env.user(10_000).await;
    let b = env.user(10_000).await;
    env.buy(&coin, &a, 10 * M, u64::MAX).await.unwrap();
    env.buy(&coin, &b, M, u64::MAX).await.unwrap();
    let (a_coin, b_coin) = (coin_ata(&a.pubkey(), &coin.mint), coin_ata(&b.pubkey(), &coin.mint));
    let a_stable = get_associated_token_address(&a.pubkey(), &env.stable_mint);

    // buy and sell in one slot: refused
    let ixs = vec![env.buy_ix(&coin, &a, M, u64::MAX), env.sell_ix(&coin, &a, M, 0, a_stable)];
    assert!(env.send(ixs, &[&a]).await.is_err(), "a same-slot buy and sell is refused");
    // buy and move to a second wallet in one slot: refused by the hook
    let ixs = vec![env.buy_ix(&coin, &a, M, u64::MAX), coin_transfer(&coin, &a_coin, &b_coin, &a.pubkey(), M)];
    assert!(env.send(ixs, &[&a]).await.is_err(), "a same-slot buy and transfer is refused");
    // the other wallet, which did not buy in this slot, still sells
    let ixs = vec![env.buy_ix(&coin, &a, M, u64::MAX), env.sell_ix(&coin, &b, M / 2, 0, get_associated_token_address(&b.pubkey(), &env.stable_mint))];
    env.send(ixs, &[&a, &b]).await.unwrap();
    // inside the hold window, in separate transactions: still refused (a leader's next slots, or a bot that waits a slot)
    env.slot_step = 1;
    env.buy(&coin, &a, M, u64::MAX).await.unwrap();
    assert!(env.sell(&coin, &a, M).await.is_err(), "a sale 1 slot after the buy is refused");
    assert!(env.send(vec![coin_transfer(&coin, &a_coin, &b_coin, &a.pubkey(), M)], &[&a]).await.is_err(), "a transfer 2 slots after the buy is refused");
    env.slot_step = jisr_math::HOLD_SLOTS;
    env.send(vec![], &[]).await.unwrap(); // the window passes
    // after the window the buyer sells and sends as usual
    env.sell(&coin, &a, M).await.unwrap();
    env.send(vec![coin_transfer(&coin, &a_coin, &b_coin, &a.pubkey(), M)], &[&a]).await.unwrap();
    env.check(&coin).await;
}

#[tokio::test]
async fn the_admin_sets_the_fee_within_two_percent_and_runs_promotions() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let admin_ix = |data: Vec<u8>, signer: Pubkey, env: &Env| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::AdminOnly { admin: signer, config: env.config }.to_account_metas(None),
        data,
    };
    let fees = |c: u16, p: u16, r: u16| jisr::instruction::SetFees { creator_bps: c, platform_bps: p, reserve_bps: r }.data();
    let creator = env.user(0).await;
    let coin = env.create_coin(&creator, "Fee Coin", "FEE").await.unwrap();
    let a = env.user(10_000).await;

    let stranger = env.user(0).await;
    assert!(env.send(vec![admin_ix(fees(0, 0, 0), stranger.pubkey(), &env)], &[&stranger]).await.is_err(), "only the admin sets the fee");
    assert!(env.send(vec![admin_ix(fees(100, 50, 51), admin.pubkey(), &env)], &[&admin]).await.is_err(), "never above 2%");
    // 2%: $1,000 buys 9.8M coins, and the market keeps $980 plus the 0.50% reserve part
    env.send(vec![admin_ix(fees(50, 100, 50), admin.pubkey(), &env)], &[&admin]).await.unwrap();
    env.buy(&coin, &a, 9_800_000 * COIN, 1000 * USD).await.unwrap();
    assert_eq!(env.stable_of(&a.pubkey()).await, 9_000 * USD);
    let m = env.check(&coin).await;
    assert_eq!((m.floor_reserve, m.creator_fees, m.platform_fees), (985 * USD, 5 * USD, 10 * USD));
    // no fee at all: selling back returns the full floor value
    env.send(vec![admin_ix(fees(0, 0, 0), admin.pubkey(), &env)], &[&admin]).await.unwrap();
    env.sell(&coin, &a, 9_800_000 * COIN).await.unwrap();
    assert_eq!(env.stable_of(&a.pubkey()).await, 9_000 * USD + 980 * USD);

    // a promotion runs until its end, 90 days at most
    let promo = |ends: i64| jisr::instruction::SetPromotion { creator_bps: 0, platform_bps: 25, reserve_bps: 25, ends }.data();
    let now: i64 = env.banks.get_sysvar::<solana_sdk::clock::Clock>().await.unwrap().unix_timestamp;
    assert!(env.send(vec![admin_ix(promo(now + 91 * 86_400), admin.pubkey(), &env)], &[&admin]).await.is_err(), "90 days at most");
    env.send(vec![admin_ix(fees(30, 50, 45), admin.pubkey(), &env)], &[&admin]).await.unwrap();
    env.send(vec![admin_ix(promo(now + 7 * 86_400), admin.pubkey(), &env)], &[&admin]).await.unwrap();
    let cfg: jisr::Config = env.load(env.config).await;
    assert_eq!(cfg.fees_now_at(now), jisr_math::Fees { creator_bps: 0, platform_bps: 25, reserve_bps: 25 });
    assert_eq!(cfg.fees_now_at(now + 8 * 86_400), jisr_math::Fees::default());
    env.check(&coin).await;
}

// ------------------------------------------------------------------ the fair lane

fn lane_batch(coin: &Coin, id: u64) -> Pubkey {
    Pubkey::find_program_address(&[jisr::LANE_SEED, coin.market.as_ref(), &id.to_le_bytes()], &jisr::ID).0
}
fn lane_vault(coin: &Coin) -> Pubkey {
    Pubkey::find_program_address(&[jisr::LANE_VAULT_SEED, coin.market.as_ref()], &jisr::ID).0
}
fn lane_account(coin: &Coin, owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[jisr::LANE_ACCOUNT_SEED, coin.market.as_ref(), owner.as_ref()], &jisr::ID).0
}

impl Env {
    async fn now(&mut self) -> i64 {
        self.banks.get_sysvar::<Clock>().await.unwrap().unix_timestamp
    }
    /// Move the clock to the start of the next batch window; returns that batch's id.
    async fn next_window(&mut self) -> u64 {
        let now = self.now().await;
        let w = jisr_math::LANE_WINDOW_SECS;
        self.warp_secs((now / w + 1) * w - now).await;
        ((now / w) + 1) as u64
    }
    async fn close_window(&mut self, id: u64) {
        let now = self.now().await;
        let end = (id as i64 + 1) * jisr_math::LANE_WINDOW_SECS;
        if now < end { self.warp_secs(end - now).await; }
    }
    async fn lane_buy(&mut self, coin: &Coin, who: &Keypair, id: u64, coins: u64, max_stable: u64, displaced: Pubkey) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::LaneOrderBuy {
                owner: who.pubkey(), config: self.config, market: coin.market, batch: lane_batch(coin, id), displaced_account: lane_account(coin, &displaced),
                lane_vault: lane_vault(coin), stable_mint: self.stable_mint, owner_stable: get_associated_token_address(&who.pubkey(), &self.stable_mint),
                token_program: spl_token::id(), system_program: solana_sdk::system_program::id(), rent: solana_sdk::sysvar::rent::id(),
            }.to_account_metas(None),
            data: jisr::instruction::LaneOrderBuy { id, coins, max_stable, displaced_owner: displaced }.data(),
        };
        self.send(vec![ix], &[who]).await
    }
    async fn lane_sell(&mut self, coin: &Coin, who: &Keypair, id: u64, coins: u64, min_stable: u64, displaced: Pubkey) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::LaneOrderSell {
                owner: who.pubkey(), config: self.config, market: coin.market, batch: lane_batch(coin, id), displaced_account: lane_account(coin, &displaced),
                coin_vault: coin.coin_vault, owner_coin: coin_ata(&who.pubkey(), &coin.mint), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint,
                hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &who.pubkey()), jisr_program: jisr::ID, system_program: solana_sdk::system_program::id(),
            }.to_account_metas(None),
            data: jisr::instruction::LaneOrderSell { id, coins, min_stable, displaced_owner: displaced }.data(),
        };
        self.send(vec![ix], &[who]).await
    }
    async fn lane_settle(&mut self, coin: &Coin, id: u64) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr::ID,
            accounts: jisr::accounts::LaneSettle { config: self.config, market: coin.market, batch: lane_batch(coin, id), lane_vault: lane_vault(coin), stable_vault: coin.stable_vault, token_program: spl_token::id() }.to_account_metas(None),
            data: jisr::instruction::LaneSettle { id }.data(),
        };
        let cu = solana_sdk::compute_budget::ComputeBudgetInstruction::set_compute_unit_limit(1_400_000);
        self.send(vec![cu, ix], &[]).await
    }
    fn lane_pay(&self, coin: &Coin, who: &Pubkey) -> jisr::accounts::LanePay {
        jisr::accounts::LanePay {
            payer: *who, config: self.config, market: coin.market, lane_vault: lane_vault(coin), owner_stable: get_associated_token_address(who, &self.stable_mint),
            coin_vault: coin.coin_vault, owner_coin: coin_ata(who, &coin.mint), stamp: stamp(&coin.mint, who), vault_stamp: stamp(&coin.mint, &coin.market),
            coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), jisr_program: jisr::ID,
            token_program: spl_token::id(), system_program: solana_sdk::system_program::id(),
        }
    }
    async fn ensure_coin_ata(&mut self, coin: &Coin, who: &Pubkey) {
        if self.banks.get_account(coin_ata(who, &coin.mint)).await.unwrap().is_none() {
            let ix = spl_associated_token_account::instruction::create_associated_token_account(&self.payer.pubkey(), who, &coin.mint, &spl_token_2022::id());
            self.send(vec![ix], &[]).await.unwrap();
        }
    }
    async fn lane_claim(&mut self, coin: &Coin, who: &Keypair, id: u64, buy: bool, index: u8) -> std::result::Result<(), BanksClientError> {
        self.ensure_coin_ata(coin, &who.pubkey()).await;
        let mut metas = vec![AccountMeta::new_readonly(who.pubkey(), true), AccountMeta::new(lane_batch(coin, id), false)];
        metas.extend(self.lane_pay(coin, &who.pubkey()).to_account_metas(None));
        let ix = Instruction { program_id: jisr::ID, accounts: metas, data: jisr::instruction::LaneClaim { id, buy, index }.data() };
        self.send(vec![ix], &[who]).await
    }
    async fn lane_withdraw(&mut self, coin: &Coin, who: &Keypair) -> std::result::Result<(), BanksClientError> {
        self.ensure_coin_ata(coin, &who.pubkey()).await;
        let mut metas = vec![AccountMeta::new_readonly(who.pubkey(), true), AccountMeta::new(lane_account(coin, &who.pubkey()), false)];
        metas.extend(self.lane_pay(coin, &who.pubkey()).to_account_metas(None));
        let ix = Instruction { program_id: jisr::ID, accounts: metas, data: jisr::instruction::LaneWithdraw {}.data() };
        self.send(vec![ix], &[who]).await
    }
    /// The market's money rules, with coins held for the lane counted: the coin vault holds the unsold supply
    /// plus `lane_coins`, and the lane vault holds `lane_stable`.
    async fn check_lane(&mut self, coin: &Coin, lane_coins: u64, lane_stable: u64) {
        let m: jisr::Market = self.load(coin.market).await;
        let math = m.math();
        assert!(self.tokens(coin.stable_vault).await >= math.accounted().unwrap(), "vault holds less than the market owes");
        assert!(math.floor_reserve >= math.floor_liability().unwrap(), "floor reserve cannot buy back every coin");
        assert_eq!(TOTAL_SUPPLY - self.tokens(coin.coin_vault).await + lane_coins, math.outstanding(), "coin count");
        assert_eq!(self.tokens(lane_vault(coin)).await, lane_stable, "lane vault");
    }
}

#[tokio::test]
async fn the_fair_lane_matches_orders_and_trades_only_the_difference() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let creator = env.user(1_000).await;
    let coin = env.create_coin(&creator, "Fair Coin", "FAIR").await.unwrap();
    let (a, b, c, d) = (env.user(10_000).await, env.user(10_000).await, env.user(10_000).await, env.user(10_000).await);
    env.buy(&coin, &c, 10 * M, u64::MAX).await.unwrap();
    env.buy(&coin, &d, 10 * M, u64::MAX).await.unwrap();

    let id = env.next_window().await;
    env.lane_buy(&coin, &a, id, 8 * M, 5_000 * USD, a.pubkey()).await.unwrap();
    env.lane_buy(&coin, &b, id, 4 * M, 5_000 * USD, b.pubkey()).await.unwrap();
    env.lane_sell(&coin, &c, id, 5 * M, 0, c.pubkey()).await.unwrap();
    env.lane_sell(&coin, &d, id, 3 * M, 0, d.pubkey()).await.unwrap();
    assert!(env.lane_buy(&coin, &creator, id, 2 * M, 100 * USD, creator.pubkey()).await.is_err(), "the creator trades instantly only");
    assert!(env.lane_settle(&coin, id).await.is_err(), "not before the window closes");
    env.check_lane(&coin, 8 * M, 10_000 * USD).await;

    let before: jisr::Market = env.load(coin.market).await;
    let out_before = before.math().outstanding();
    env.close_window(id).await;
    env.lane_settle(&coin, id).await.unwrap();
    assert!(env.lane_settle(&coin, id).await.is_err(), "settled once");
    let m: jisr::Market = env.load(coin.market).await;
    assert_eq!(m.math().outstanding(), out_before + 4 * M, "only the 4M difference was bought from the market");

    // one price per side
    let acc = env.banks.get_account(lane_batch(&coin, id)).await.unwrap().unwrap();
    let batch: jisr::LaneBatch = *bytemuck::from_bytes(&acc.data[8..8 + core::mem::size_of::<jisr::LaneBatch>()]);
    let p = batch.price();
    let cost = |coins: u64| p.cost(coins).unwrap();
    let got = |coins: u64| p.proceeds(coins).unwrap();
    assert!(cost(8 * M) <= 5_000 * USD && got(5 * M) > 0);
    // everyone takes their result
    let a0 = env.stable_of(&a.pubkey()).await;
    env.lane_claim(&coin, &a, id, true, 0).await.unwrap();
    assert!(env.lane_claim(&coin, &a, id, true, 0).await.is_err(), "claimed once");
    assert!(env.lane_claim(&coin, &a, id, true, 1).await.is_err(), "someone else's order");
    assert_eq!(env.tokens(coin_ata(&a.pubkey(), &coin.mint)).await, 8 * M);
    assert_eq!(env.stable_of(&a.pubkey()).await - a0, 5_000 * USD - cost(8 * M));
    env.lane_claim(&coin, &b, id, true, 1).await.unwrap();
    let c0 = env.stable_of(&c.pubkey()).await;
    env.lane_claim(&coin, &c, id, false, 0).await.unwrap();
    assert_eq!(env.stable_of(&c.pubkey()).await - c0, got(5 * M));
    env.lane_claim(&coin, &d, id, false, 1).await.unwrap();
    let lv = env.tokens(lane_vault(&coin)).await;
    env.check_lane(&coin, 0, lv).await;
    assert!(env.tokens(lane_vault(&coin)).await <= 2, "only rounding dust can stay in the lane vault");
    // the fee on the 8M matched inside the batch reached the creator and the platform
    // (the 4M bought from the market pays its own fee too; the matched 8M adds the lane's part on top)
    let q = { let mut mm = before.math(); mm.fees = jisr_math::Fees::default(); mm.quote_buy(4 * M).unwrap() };
    assert!(m.creator_fees > before.creator_fees + q.creator_fee && m.platform_fees > before.platform_fees + q.platform_fee);
}

#[tokio::test]
async fn the_fair_lane_sells_the_difference_refunds_limits_and_keeps_larger_orders() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = Keypair::new();
    env.initialize(&admin, platform.pubkey()).await;
    let creator = env.user(0).await;
    let coin = env.create_coin(&creator, "Lane Two", "LANE").await.unwrap();
    let (a, b, c) = (env.user(100_000).await, env.user(100_000).await, env.user(100_000).await);
    env.buy(&coin, &b, 20 * M, u64::MAX).await.unwrap();
    env.buy(&coin, &c, 20 * M, u64::MAX).await.unwrap();

    // more sells than buys: the difference is sold to the market; a buy with too low a limit is left out
    let id = env.next_window().await;
    env.lane_buy(&coin, &a, id, 2 * M, 5_000 * USD, a.pubkey()).await.unwrap();
    env.lane_sell(&coin, &b, id, 10 * M, 1, b.pubkey()).await.unwrap();
    env.lane_sell(&coin, &c, id, 6 * M, u64::MAX / 4, c.pubkey()).await.unwrap(); // asks far too much
    let out = { let m: jisr::Market = env.load(coin.market).await; m.math().outstanding() };
    env.close_window(id).await;
    env.lane_settle(&coin, id).await.unwrap();
    let m: jisr::Market = env.load(coin.market).await;
    assert_eq!(m.math().outstanding(), out - 8 * M, "10M sold, 2M bought: 8M went back to the market");
    let c_coins = env.tokens(coin_ata(&c.pubkey(), &coin.mint)).await;
    env.lane_claim(&coin, &c, id, false, 1).await.unwrap();
    assert_eq!(env.tokens(coin_ata(&c.pubkey(), &coin.mint)).await, c_coins + 6 * M, "a sell left out gets its coins back");
    env.lane_claim(&coin, &a, id, true, 0).await.unwrap();
    env.lane_claim(&coin, &b, id, false, 0).await.unwrap();
    let lv = env.tokens(lane_vault(&coin)).await;
    env.check_lane(&coin, 0, lv).await;

    // a full side keeps the larger orders; the smallest is credited to its owner's lane account
    let id = env.next_window().await;
    let mut wallets = vec![];
    for i in 0..jisr_math::LANE_MAX_ORDERS {
        let w = env.user(1_000).await;
        env.lane_buy(&coin, &w, id, M, (100 + i as u64) * USD, w.pubkey()).await.unwrap();
        wallets.push(w);
    }
    let late = env.user(1_000).await;
    assert!(env.lane_buy(&coin, &late, id, M, 50 * USD, wallets[0].pubkey()).await.is_err(), "a smaller order cannot enter a full batch");
    assert!(env.lane_buy(&coin, &late, id, M, 200 * USD, late.pubkey()).await.is_err(), "the pushed-out owner's account must be named");
    env.lane_buy(&coin, &late, id, M, 200 * USD, wallets[0].pubkey()).await.unwrap();
    let acct: jisr::LaneAccount = env.load(lane_account(&coin, &wallets[0].pubkey())).await;
    assert_eq!(acct.stable_owed, 100 * USD);
    let w0 = env.stable_of(&wallets[0].pubkey()).await;
    env.lane_withdraw(&coin, &wallets[0]).await.unwrap();
    assert_eq!(env.stable_of(&wallets[0].pubkey()).await, w0 + 100 * USD);
}

/// Re-inject: money set aside by a protected buy pays for a new buy at the current price, with the
/// normal fee. No stablecoin moves: the money is already in the vault and only changes its label.
#[tokio::test]
async fn reinject_buys_coins_with_the_set_aside_money() {
    let mut env = Env::new().await;
    let admin = env.user(0).await;
    let platform = env.user(0).await;
    let creator = env.user(0).await;
    env.initialize(&admin, platform.pubkey()).await;
    let coin = env.create_coin(&creator, "Karak Chai", "KARAK").await.unwrap();
    let mut users = vec![];
    for _ in 0..34 {
        users.push(env.user(100_000).await);
    }
    for u in users.iter().take(32) {
        env.buy(&coin, u, MAX_WALLET, u64::MAX).await.unwrap();
    }
    let (a, b) = (&users[32], &users[33]);
    let (config, stable_mint) = (env.config, env.stable_mint);
    let reinject_ix = |who: &Keypair, coins_out: u64, max_protected_in: u64| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::Reinject {
            buyer: who.pubkey(), config, market: coin.market, protection: protection_address(&coin, &who.pubkey()), coin_vault: coin.coin_vault,
            buyer_coin: coin_ata(&who.pubkey(), &coin.mint), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint),
            system_program: solana_sdk::system_program::id(), stamp: stamp(&coin.mint, &who.pubkey()), vault_stamp: stamp(&coin.mint, &coin.market), jisr_program: jisr::ID,
        }.to_account_metas(None),
        data: jisr::instruction::Reinject { coins_out, max_protected_in }.data(),
    };

    // a protected buy at 70% sets money aside in the buyer's name
    let buyer_coin = coin_ata(&a.pubkey(), &coin.mint);
    let protection = protection_address(&coin, &a.pubkey());
    let create_ata = spl_associated_token_account::instruction::create_associated_token_account(&env.payer.pubkey(), &a.pubkey(), &coin.mint, &spl_token_2022::id());
    let protected_buy = Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::BuyProtected {
            buyer: a.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            buyer_stable: get_associated_token_address(&a.pubkey(), &stable_mint), buyer_coin, token_program: spl_token::id(), system_program: solana_sdk::system_program::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, vault_stamp: stamp(&coin.mint, &coin.market), }.to_account_metas(None),
        data: jisr::instruction::BuyProtected { coins_out: 4 * M, protect_bps: 7_000, max_stable_in: u64::MAX }.data(),
    };
    env.send(vec![create_ata, protected_buy], &[a]).await.unwrap();
    let set_aside = env.load::<jisr::Protection>(protection).await.amount;
    assert!(set_aside > 0);

    // a wallet with nothing set aside cannot re-inject
    env.buy(&coin, b, M, u64::MAX).await.unwrap();
    let none = reinject_ix(b, M, u64::MAX);
    assert!(env.send(vec![none], &[b]).await.is_err(), "no protection account, no re-inject");

    let m = env.check(&coin).await;
    let q = m.math().quote_buy(4 * M).unwrap();
    assert!(q.total <= set_aside, "70% set aside covers a buy of the same size");
    let too_big = reinject_ix(a, 16 * M, u64::MAX);
    assert!(env.send(vec![too_big], &[a]).await.is_err(), "not more than the money set aside");
    let limited = reinject_ix(a, 4 * M, q.total - 1);
    assert!(env.send(vec![limited], &[a]).await.is_err(), "the buyer's limit is kept");

    let (wallet_before, vault_before, coins_before) = (env.stable_of(&a.pubkey()).await, env.tokens(coin.stable_vault).await, env.tokens(buyer_coin).await);
    let ix = reinject_ix(a, 4 * M, q.total);
    env.send(vec![ix], &[a]).await.unwrap();
    assert_eq!(env.tokens(buyer_coin).await - coins_before, 4 * M, "the coins arrive");
    assert_eq!(env.stable_of(&a.pubkey()).await, wallet_before, "nothing leaves the buyer's wallet");
    assert_eq!(env.tokens(coin.stable_vault).await, vault_before, "no money enters or leaves the vault");
    let p: jisr::Protection = env.load(protection).await;
    assert_eq!(p.amount, set_aside - q.total, "the set-aside money paid the price and the fee");
    assert_eq!(p.reinjected, 4 * M);
    let after = env.check(&coin).await;
    assert_eq!(after.protected_total, m.protected_total - q.total);
    assert_eq!(after.curve_out, m.curve_out + 4 * M, "recorded like any other buy");
    assert_eq!(after.creator_fees - m.creator_fees, q.creator_fee, "with the normal fee");

    // the hold window applies as after any buy: no sale in the same slot
    env.slot_step = 0;
    let again = reinject_ix(a, M, u64::MAX);
    env.send(vec![again], &[a]).await.unwrap();
    assert!(env.sell(&coin, a, M).await.is_err(), "no sale in the slot of a re-inject");
    env.slot_step = jisr_math::HOLD_SLOTS;
    env.send(vec![], &[]).await.unwrap(); // the window passes

    let sell_protected_ix = |coins_in: u64| Instruction {
        program_id: jisr::ID,
        accounts: jisr::accounts::SellProtected {
            seller: a.pubkey(), config, market: coin.market, protection, coin_vault: coin.coin_vault, stable_vault: coin.stable_vault,
            seller_coin: buyer_coin, recipient_stable: get_associated_token_address(&a.pubkey(), &stable_mint), token_program: spl_token::id(), coin_token_program: spl_token_2022::id(), coin_mint: coin.mint, hook_program: jisr_hook::ID, extra_metas: extra_metas(&coin.mint), stamp: stamp(&coin.mint, &a.pubkey()), jisr_program: jisr::ID, }.to_account_metas(None),
        data: jisr::instruction::SellProtected { coins_in, min_stable_out: 0 }.data(),
    };

    // Review finding L-3: the count of re-injected coins survives an emptied protection account. Spend every
    // last unit of the set-aside money on a re-inject, then sell one unit: the account must stay while the
    // wallet still holds coins, or emptying and remaking it would start the 2.5% count again.
    let left = env.load::<jisr::Protection>(protection).await.amount;
    let math = env.load::<jisr::Market>(coin.market).await.math();
    let (mut lo, mut hi) = (0u64, MAX_WALLET - 5 * M);
    while lo < hi {
        let mid = lo + (hi - lo + 1) / 2;
        if math.quote_buy(mid).map(|q| q.total <= left).unwrap_or(false) { lo = mid } else { hi = mid - 1 }
    }
    assert_eq!(math.quote_buy(lo).unwrap().total, left, "a re-inject can use the set-aside money to the last unit");
    let all_in = reinject_ix(a, lo, left);
    env.send(vec![all_in], &[a]).await.unwrap();
    let p: jisr::Protection = env.load(protection).await;
    assert_eq!((p.amount, p.reinjected), (0, 5 * M + lo));
    let one = sell_protected_ix(1);
    env.send(vec![one], &[a]).await.unwrap();
    let p: jisr::Protection = env.load(protection).await;
    assert_eq!((p.amount, p.reinjected), (0, 5 * M + lo), "the account and its count stay while the wallet holds the coin");

    // the wallet leaves: the sale pays the market's price, and the empty account goes
    let held = env.tokens(buyer_coin).await;
    let net = env.load::<jisr::Market>(coin.market).await.math().quote_sell(held).unwrap().net;
    let before = env.stable_of(&a.pubkey()).await;
    let sell_all = sell_protected_ix(held);
    env.send(vec![sell_all], &[a]).await.unwrap();
    assert_eq!(env.stable_of(&a.pubkey()).await - before, net);
    assert!(env.banks.get_account(protection).await.unwrap().is_none(), "nothing left in the wallet's name: the account is closed");
    let end = env.check(&coin).await;
    assert_eq!(end.protected_total, 0);
}
