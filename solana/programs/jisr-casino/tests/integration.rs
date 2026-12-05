//! The casino program run inside a local test bank: launch, buy, sell, the fee split, the creator's part
//! collected and handed on, and the curve completing into an open pool. After every step the curve
//! account must hold exactly its rent, the SOL of the pool and the creator's part that waits.
use anchor_lang::prelude::*;
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address_with_program_id, spl_associated_token_account};
use anchor_spl::token_2022::spl_token_2022;
use jisr_casino::{CREATOR_BPS, FEE_BPS, PLATFORM_BPS};
use jisr_math::casino::{Curve as Math, BPS, INITIAL_REAL_TOKEN_RESERVES, TOTAL_SUPPLY, UNIT};
use solana_program_test::*;
use solana_sdk::instruction::Instruction;
use solana_sdk::signature::{Keypair, Signer};
use solana_sdk::transaction::Transaction;

const SOL: u64 = 1_000_000_000;

/// Anchor wants one lifetime for the account slice and its contents; the test bank passes two.
fn entry<'a, 'b, 'c, 'd>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &'d [u8]) -> anchor_lang::solana_program::entrypoint::ProgramResult {
    let accounts: &'c [AccountInfo<'c>] = Box::leak(Box::new(accounts.to_vec()));
    jisr_casino::entry(program_id, accounts, data)
}

fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &spl_token_2022::id())
}

struct Env {
    banks: BanksClient,
    payer: Keypair,
    config: Pubkey,
    platform: Pubkey,
    /// The wallet that deployed the program: the loader names it as the upgrade authority.
    deployer: Keypair,
    nonce: u64,
}

/// The program's data account as the loader keeps it: where the upgrade authority is recorded.
fn program_data_address() -> Pubkey {
    Pubkey::find_program_address(&[jisr_casino::ID.as_ref()], &solana_sdk::bpf_loader_upgradeable::id()).0
}

struct Coin {
    mint: Pubkey,
    curve: Pubkey,
    vault: Pubkey,
}

impl Env {
    async fn new() -> Env {
        let mut pt = ProgramTest::new("jisr_casino", jisr_casino::ID, processor!(entry));
        pt.prefer_bpf(false);
        // what a real deployment leaves behind: the loader's record of who may still upgrade the program
        let deployer = Keypair::new();
        let mut data = vec![3u8, 0, 0, 0]; // UpgradeableLoaderState::ProgramData
        data.extend_from_slice(&0u64.to_le_bytes()); // slot
        data.push(1); // Some(upgrade authority)
        data.extend_from_slice(deployer.pubkey().as_ref());
        pt.add_account(program_data_address(), solana_sdk::account::Account { lamports: 1_000_000_000, data, owner: solana_sdk::bpf_loader_upgradeable::id(), executable: false, rent_epoch: 0 });
        pt.add_account(deployer.pubkey(), solana_sdk::account::Account { lamports: 10 * SOL, data: vec![], owner: solana_sdk::system_program::id(), executable: false, rent_epoch: 0 });
        let ctx = pt.start_with_context().await;
        let (banks, payer) = (ctx.banks_client.clone(), ctx.payer.insecure_clone());
        let config = Pubkey::find_program_address(&[jisr_casino::CONFIG_SEED], &jisr_casino::ID).0;
        Env { banks, payer, config, platform: Pubkey::default(), deployer, nonce: 0 }
    }

    async fn send(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) -> std::result::Result<(), BanksClientError> {
        let hash = self.banks.get_latest_blockhash().await.unwrap();
        // a tiny self-transfer of a different amount makes two otherwise equal transactions different
        self.nonce += 1;
        let mut ixs = ixs;
        ixs.push(solana_sdk::system_instruction::transfer(&self.payer.pubkey(), &self.payer.pubkey(), self.nonce));
        let mut all: Vec<&Keypair> = vec![&self.payer];
        all.extend_from_slice(signers);
        let tx = Transaction::new_signed_with_payer(&ixs, Some(&self.payer.pubkey()), &all, hash);
        self.banks.process_transaction(tx).await
    }

    /// A wallet with `sol` SOL.
    async fn user(&mut self, sol: u64) -> Keypair {
        let kp = Keypair::new();
        let ix = solana_sdk::system_instruction::transfer(&self.payer.pubkey(), &kp.pubkey(), sol * SOL);
        self.send(vec![ix], &[]).await.unwrap();
        kp
    }

    fn initialize_ix(&self, admin: &Keypair, platform: Pubkey) -> Instruction {
        Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::Initialize { admin: admin.pubkey(), config: self.config, program_data: program_data_address(), system_program: solana_sdk::system_program::id() }.to_account_metas(None),
            data: jisr_casino::instruction::Initialize { platform_wallet: platform }.data(),
        }
    }

    /// Started by the wallet that deployed the program, the only one that can.
    async fn initialize(&mut self, platform: Pubkey) -> Keypair {
        let admin = self.deployer.insecure_clone();
        let ix = self.initialize_ix(&admin, platform);
        self.send(vec![ix], &[&admin]).await.unwrap();
        self.platform = platform;
        admin
    }

    async fn collect_platform(&mut self, coin: &Coin, wallet: Pubkey) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::CollectPlatformFee { config: self.config, curve: coin.curve, platform_wallet: wallet }.to_account_metas(None),
            data: jisr_casino::instruction::CollectPlatformFee {}.data(),
        };
        self.send(vec![ix], &[]).await
    }

    async fn create(&mut self, creator: &Keypair, name: &str, symbol: &str) -> std::result::Result<Coin, BanksClientError> {
        let cfg: jisr_casino::Config = self.load(self.config).await;
        let mint = Pubkey::find_program_address(&[jisr_casino::COIN_SEED, &cfg.coin_count.to_le_bytes()], &jisr_casino::ID).0;
        let curve = Pubkey::find_program_address(&[jisr_casino::CURVE_SEED, mint.as_ref()], &jisr_casino::ID).0;
        let coin = Coin { mint, curve, vault: ata(&curve, &mint) };
        let ix = Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::Create {
                creator: creator.pubkey(), config: self.config, mint, curve, vault: coin.vault,
                token_program: spl_token_2022::id(), associated_token_program: spl_associated_token_account::id(), system_program: solana_sdk::system_program::id(),
            }.to_account_metas(None),
            data: jisr_casino::instruction::Create { name: name.into(), symbol: symbol.into(), uri: "https://meta.example/coin".into() }.data(),
        };
        self.send(vec![ix], &[creator]).await.map(|_| coin)
    }

    async fn buy(&mut self, coin: &Coin, buyer: &Keypair, tokens: u64, max_sol_cost: u64) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::Buy {
                buyer: buyer.pubkey(), curve: coin.curve, mint: coin.mint, vault: coin.vault, buyer_coin: ata(&buyer.pubkey(), &coin.mint),
                token_program: spl_token_2022::id(), associated_token_program: spl_associated_token_account::id(), system_program: solana_sdk::system_program::id(),
            }.to_account_metas(None),
            data: jisr_casino::instruction::Buy { tokens, max_sol_cost }.data(),
        };
        self.send(vec![ix], &[buyer]).await
    }

    async fn sell(&mut self, coin: &Coin, seller: &Keypair, tokens: u64, min_sol_output: u64) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::Sell {
                seller: seller.pubkey(), curve: coin.curve, mint: coin.mint, vault: coin.vault, seller_coin: ata(&seller.pubkey(), &coin.mint),
                token_program: spl_token_2022::id(),
            }.to_account_metas(None),
            data: jisr_casino::instruction::Sell { tokens, min_sol_output }.data(),
        };
        self.send(vec![ix], &[seller]).await
    }

    async fn collect(&mut self, coin: &Coin, fee_wallet: Pubkey) -> std::result::Result<(), BanksClientError> {
        let ix = Instruction {
            program_id: jisr_casino::ID,
            accounts: jisr_casino::accounts::CollectCreatorFee { curve: coin.curve, fee_wallet }.to_account_metas(None),
            data: jisr_casino::instruction::CollectCreatorFee {}.data(),
        };
        self.send(vec![ix], &[]).await
    }

    async fn load<T: AccountDeserialize>(&mut self, key: Pubkey) -> T {
        let acc = self.banks.get_account(key).await.unwrap().expect("account exists");
        T::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }

    async fn lamports(&mut self, key: Pubkey) -> u64 {
        self.banks.get_balance(key).await.unwrap()
    }

    async fn tokens(&mut self, account: Pubkey) -> u64 {
        match self.banks.get_account(account).await.unwrap() {
            Some(a) => u64::from_le_bytes(a.data[64..72].try_into().unwrap()),
            None => 0,
        }
    }

    /// The curve account holds its rent, the pool's SOL and the creator's waiting part, and nothing else;
    /// the vault holds every coin that is not in a wallet.
    async fn check(&mut self, coin: &Coin) -> jisr_casino::Curve {
        let c: jisr_casino::Curve = self.load(coin.curve).await;
        let acc = self.banks.get_account(coin.curve).await.unwrap().unwrap();
        let rent = self.banks.get_rent().await.unwrap().minimum_balance(acc.data.len());
        assert_eq!(acc.lamports, rent + c.real_sol_reserves + c.creator_fees + c.platform_fees, "the curve account holds exactly what it owes");
        let sold = if c.complete { TOTAL_SUPPLY - c.real_token_reserves } else { INITIAL_REAL_TOKEN_RESERVES - c.real_token_reserves };
        assert_eq!(self.tokens(coin.vault).await, TOTAL_SUPPLY - sold, "the vault holds every coin not sold");
        c
    }
}

#[tokio::test]
async fn launch_buy_sell_and_the_fee_split() {
    let mut env = Env::new().await;
    let platform = env.user(1).await;
    let creator = env.user(1).await;
    let a = env.user(100).await;
    // H-2: a stranger cannot start the program, even with the right accounts; only the deployer can, once
    let early = env.user(1).await;
    let grab = env.initialize_ix(&early, early.pubkey());
    assert!(env.send(vec![grab], &[&early]).await.is_err(), "a stranger cannot start the program");
    let admin = env.initialize(platform.pubkey()).await;
    let again = env.initialize_ix(&admin, early.pubkey());
    assert!(env.send(vec![again], &[&admin]).await.is_err(), "it starts once");

    assert!(env.create(&creator, "X", "XX").await.is_err(), "a one-letter name is refused");
    let coin = env.create(&creator, "Casino Cat", "CCAT").await.unwrap();
    let c = env.check(&coin).await;
    assert_eq!(c.math(), Math::new(), "pump.fun's starting numbers");
    assert_eq!(env.tokens(coin.vault).await, TOTAL_SUPPLY, "the whole supply sits in the curve; the creator gets none");
    assert_eq!((c.creator, c.fee_wallet), (creator.pubkey(), creator.pubkey()));
    // the right to mint is gone
    let mint_acc = env.banks.get_account(coin.mint).await.unwrap().unwrap();
    assert_eq!(&mint_acc.data[0..4], &[0, 0, 0, 0], "no mint authority");

    // the first whole SOL buys 34,612,903.225806 coins, as on pump.fun
    let tokens = Math::new().tokens_for_sol(SOL).unwrap();
    assert_eq!(tokens, 34_612_903_225_806);
    let q = Math::new().quote_buy(tokens, FEE_BPS).unwrap();
    let total = q.sol + q.fee;
    assert!(env.buy(&coin, &a, tokens, total - 1).await.is_err(), "the buyer's limit is kept");
    let (a_before, p_before) = (env.lamports(a.pubkey()).await, env.lamports(platform.pubkey()).await);
    env.buy(&coin, &a, tokens, total).await.unwrap();
    let c = env.check(&coin).await;
    let (to_creator, to_platform) = (q.sol * CREATOR_BPS / BPS, q.sol * PLATFORM_BPS / BPS);
    assert_eq!(env.tokens(ata(&a.pubkey(), &coin.mint)).await, tokens);
    assert_eq!(env.lamports(platform.pubkey()).await, p_before, "a trade pays no outside wallet");
    assert_eq!(c.platform_fees, to_platform, "0.50% waits for the platform wallet");
    assert_eq!(c.creator_fees, to_creator, "0.30% waits for the creator");
    assert_eq!(c.real_sol_reserves, q.sol + (q.fee - to_creator - to_platform), "the rest of the fee stays in the pool");
    // the buyer paid the price, the fee and the rent of the new coin account, nothing more
    let coin_acc = env.banks.get_account(ata(&a.pubkey(), &coin.mint)).await.unwrap().unwrap();
    assert_eq!(a_before - env.lamports(a.pubkey()).await, total + coin_acc.lamports);

    // sell half back
    let half = tokens / 2;
    let q = c.math().quote_sell(half, FEE_BPS).unwrap();
    let out = q.sol - q.fee;
    assert!(env.sell(&coin, &a, half, out + 1).await.is_err(), "the seller's limit is kept");
    let (a_before, p_before) = (env.lamports(a.pubkey()).await, env.lamports(platform.pubkey()).await);
    env.sell(&coin, &a, half, out).await.unwrap();
    let c2 = env.check(&coin).await;
    assert_eq!(env.lamports(a.pubkey()).await - a_before, out);
    assert_eq!(env.lamports(platform.pubkey()).await, p_before);
    assert_eq!(c2.platform_fees, to_platform + q.sol * PLATFORM_BPS / BPS);
    assert_eq!(c2.creator_fees, to_creator + q.sol * CREATOR_BPS / BPS);

    // the platform's part: anyone may trigger the payment, it only goes to the wallet in the config
    assert!(env.collect_platform(&coin, a.pubkey()).await.is_err(), "not to another wallet");
    env.collect_platform(&coin, platform.pubkey()).await.unwrap();
    assert_eq!(env.lamports(platform.pubkey()).await - p_before, c2.platform_fees);
    let c2b = env.check(&coin).await;
    assert_eq!((c2b.platform_fees, c2b.platform_fees_paid), (0, c2.platform_fees));
    assert!(env.collect_platform(&coin, platform.pubkey()).await.is_err(), "nothing left to collect");
    assert_eq!(env.tokens(ata(&a.pubkey(), &coin.mint)).await, tokens - half);

    // the creator's part: anyone may trigger the payment, it only goes to the wallet that holds the right
    let stranger = env.user(1).await;
    assert!(env.collect(&coin, stranger.pubkey()).await.is_err(), "not to another wallet");
    let before = env.lamports(creator.pubkey()).await;
    env.collect(&coin, creator.pubkey()).await.unwrap();
    let c3 = env.check(&coin).await;
    assert_eq!(env.lamports(creator.pubkey()).await - before, c2.creator_fees);
    assert_eq!((c3.creator_fees, c3.creator_fees_paid), (0, c2.creator_fees), "the account shows what was collected");
    assert!(env.collect(&coin, creator.pubkey()).await.is_err(), "nothing left to collect");

    // the right is handed to another wallet: later fees go there, and the account says so
    let heir = env.user(1).await;
    let move_ix = |signer: Pubkey, to: Pubkey| Instruction {
        program_id: jisr_casino::ID,
        accounts: jisr_casino::accounts::MoveFeeRight { fee_wallet: signer, curve: coin.curve }.to_account_metas(None),
        data: jisr_casino::instruction::MoveFeeRight { to }.data(),
    };
    assert!(env.send(vec![move_ix(stranger.pubkey(), stranger.pubkey())], &[&stranger]).await.is_err(), "only the holder of the right");
    env.send(vec![move_ix(creator.pubkey(), heir.pubkey())], &[&creator]).await.unwrap();
    env.buy(&coin, &a, 1_000_000 * UNIT, u64::MAX).await.unwrap();
    let c4 = env.check(&coin).await;
    assert_eq!((c4.creator, c4.fee_wallet), (creator.pubkey(), heir.pubkey()));
    assert!(env.collect(&coin, creator.pubkey()).await.is_err(), "the creator no longer holds the right");
    let before = env.lamports(heir.pubkey()).await;
    env.collect(&coin, heir.pubkey()).await.unwrap();
    assert_eq!(env.lamports(heir.pubkey()).await - before, c4.creator_fees);
    let c5 = env.check(&coin).await;
    assert_eq!(c5.creator_fees_paid, c2.creator_fees + c4.creator_fees);

    // only the admin changes the platform wallet
    let config = env.config;
    let set = |signer: Pubkey, to: Pubkey| Instruction {
        program_id: jisr_casino::ID,
        accounts: jisr_casino::accounts::AdminOnly { admin: signer, config }.to_account_metas(None),
        data: jisr_casino::instruction::SetPlatformWallet { new_wallet: to }.data(),
    };
    let (bad, good) = (set(stranger.pubkey(), stranger.pubkey()), set(admin.pubkey(), heir.pubkey()));
    assert!(env.send(vec![bad], &[&stranger]).await.is_err());
    env.send(vec![good], &[&admin]).await.unwrap();
    env.platform = heir.pubkey();
    env.buy(&coin, &a, 1_000_000 * UNIT, u64::MAX).await.unwrap();
    let c6 = env.check(&coin).await;
    assert!(env.collect_platform(&coin, platform.pubkey()).await.is_err(), "the old platform wallet is refused");
    let before = env.lamports(heir.pubkey()).await;
    env.collect_platform(&coin, heir.pubkey()).await.unwrap();
    assert_eq!(env.lamports(heir.pubkey()).await - before, c6.platform_fees);

    // H-1: whatever the admin names as the platform wallet, trading goes on. An address no transaction may
    // write to, and a wallet with no SOL at all, used to stop every buy and sale.
    for bad_wallet in [solana_sdk::sysvar::clock::id(), solana_sdk::system_program::id(), Keypair::new().pubkey()] {
        let ix = set(admin.pubkey(), bad_wallet);
        env.send(vec![ix], &[&admin]).await.unwrap();
        env.buy(&coin, &a, UNIT, u64::MAX).await.unwrap();
        env.sell(&coin, &a, UNIT, 0).await.unwrap();
        env.check(&coin).await;
    }

    // the admin role is handed on in two steps: named by the admin, taken by the named wallet
    let propose = |signer: Pubkey, to: Pubkey| Instruction {
        program_id: jisr_casino::ID,
        accounts: jisr_casino::accounts::AdminOnly { admin: signer, config }.to_account_metas(None),
        data: jisr_casino::instruction::ProposeAdmin { new_admin: to }.data(),
    };
    let accept = |signer: Pubkey| Instruction {
        program_id: jisr_casino::ID,
        accounts: jisr_casino::accounts::AcceptAdmin { new_admin: signer, config }.to_account_metas(None),
        data: jisr_casino::instruction::AcceptAdmin {}.data(),
    };
    let (p_bad, p_good, a_bad, a_good) = (propose(stranger.pubkey(), stranger.pubkey()), propose(admin.pubkey(), heir.pubkey()), accept(stranger.pubkey()), accept(heir.pubkey()));
    let (old_sets, new_sets) = (set(admin.pubkey(), platform.pubkey()), set(heir.pubkey(), platform.pubkey()));
    assert!(env.send(vec![p_bad], &[&stranger]).await.is_err(), "only the admin names the next admin");
    assert!(env.send(vec![a_bad.clone()], &[&stranger]).await.is_err(), "nobody is named yet");
    env.send(vec![p_good], &[&admin]).await.unwrap();
    assert!(env.send(vec![a_bad], &[&stranger]).await.is_err(), "only the named wallet accepts");
    env.send(vec![a_good], &[&heir]).await.unwrap();
    let cfg: jisr_casino::Config = env.load(env.config).await;
    assert_eq!((cfg.admin, cfg.pending_admin), (heir.pubkey(), Pubkey::default()));
    assert!(env.send(vec![old_sets], &[&admin]).await.is_err(), "the old admin has no power left");
    env.send(vec![new_sets], &[&heir]).await.unwrap();
}

#[tokio::test]
async fn the_curve_completes_into_an_open_pool_and_everyone_can_leave() {
    let mut env = Env::new().await;
    let platform = env.user(1).await;
    let creator = env.user(1).await;
    let a = env.user(200).await;
    let b = env.user(200).await;
    env.initialize(platform.pubkey()).await;
    let coin = env.create(&creator, "Second Coin", "TWO").await.unwrap();
    let second = env.create(&creator, "Third Coin", "THREE").await.unwrap();
    assert_ne!(coin.mint, second.mint, "every coin has its own address");

    // O3: a name, ticker and link of 37 bytes together used to make the launch fail (the coin's account came
    // out two bytes longer than the rent paid for)
    let odd = env.create(&creator, "Rent Cat", "RCAT").await.unwrap();
    env.check(&odd).await;

    // one buyer takes most of the curve
    let first = 700_000_000 * UNIT;
    env.buy(&coin, &a, first, u64::MAX).await.unwrap();
    let c = env.check(&coin).await;
    assert!(!c.complete);
    // O4: somebody buys one unit just before the buy that would complete the curve. That buy asked for what
    // was left a moment ago; it gets what is left now, and the curve completes.
    let rest = INITIAL_REAL_TOKEN_RESERVES - first;
    env.buy(&coin, &a, 1, u64::MAX).await.unwrap();
    assert!(env.buy(&coin, &b, rest, 1).await.is_err(), "the buyer's limit is still kept");
    env.buy(&coin, &b, rest, u64::MAX).await.unwrap();
    assert_eq!(env.tokens(ata(&b.pubkey(), &coin.mint)).await, rest - 1, "the buyer got what was left");
    let c = env.check(&coin).await;
    assert!(c.complete, "the curve is complete");
    assert!(env.buy(&coin, &b, c.real_token_reserves + 1, u64::MAX).await.is_err(), "the pool cannot sell more than it holds");
    assert_eq!(c.real_token_reserves, TOTAL_SUPPLY - INITIAL_REAL_TOKEN_RESERVES, "206.9M coins go on in the pool");
    assert!(c.real_sol_reserves > 85 * SOL && c.real_sol_reserves < 87 * SOL, "about 85 SOL paid in, plus the pool's part of the fees");
    assert_eq!(c.virtual_sol_reserves, c.real_sol_reserves, "the virtual SOL is dropped: the pool trades what it really holds");

    // the pool keeps trading both ways
    env.buy(&coin, &b, 1_000_000 * UNIT, u64::MAX).await.unwrap();
    env.check(&coin).await;
    let held_a = env.tokens(ata(&a.pubkey(), &coin.mint)).await;
    env.sell(&coin, &a, held_a, 0).await.unwrap();
    env.check(&coin).await;
    let held_b = env.tokens(ata(&b.pubkey(), &coin.mint)).await;
    env.sell(&coin, &b, held_b, 0).await.unwrap();
    let c = env.check(&coin).await;
    assert_eq!(env.tokens(coin.vault).await, TOTAL_SUPPLY, "every coin came back");
    assert!(c.real_sol_reserves > 0, "the pool's part of the fees stays in the pool");
    // the other coin was never touched
    let other = env.check(&second).await;
    assert_eq!(other.math(), Math::new());
}
