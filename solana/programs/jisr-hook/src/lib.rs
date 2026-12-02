//! Transfer check for Jisr coins on Solana (Token-2022 transfer hook).
//!
//! Token-2022 calls this program on every transfer of a Jisr coin. It enforces, on chain, what the EVM coin
//! enforces in `Coin._update`:
//!   * a wallet holds a coin in one account only, its associated token account, so the 2.5% limit counts
//!     every coin a wallet holds (coins cannot be parked in a second account of the same wallet);
//!   * after a transfer between wallets, the receiving wallet holds at most 2.5% of supply;
//!   * the coin's creator cannot move coins to another wallet until day 64 after launch, when all of them
//!     are unlocked (launch rule; selling back to the market is limited by the Jisr program: nothing for
//!     30 days, then 3% a day).
//! Transfers out of or into the coin's market vault (buys and sells) are left to the Jisr program, which
//! applies the same limit there, with the exception for protected buys.
//!
//! Who controls what: nothing here can move, freeze or create coins. The only state is one list per coin,
//! written once at launch, naming the coin's market vault and the market itself (where the creator and the
//! launch time are read). It is written only with the signature of the
//! coin's mint authority, which at that moment is the Jisr market (a program address with no key), inside
//! the same instruction that creates the coin; nobody can write it first or change it later.
//!
//! What it cannot do: stop one person from using many wallets. No per-wallet rule can.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;
use anchor_lang::solana_program::program_option::COption;
use anchor_lang::solana_program::system_instruction;
use spl_tlv_account_resolution::{account::ExtraAccountMeta, seeds::Seed, state::ExtraAccountMetaList};
use spl_token_2022::extension::StateWithExtensions;
use spl_transfer_hook_interface::instruction::{ExecuteInstruction, TransferHookInstruction};

declare_id!("HookJisr11111111111111111111111111111111111");

/// The seed Token-2022 and wallets use to find a coin's list of extra accounts.
pub const EXTRA_METAS_SEED: &[u8] = b"extra-account-metas";
const ATA_PROGRAM: Pubkey =
    anchor_lang::solana_program::pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/// A wallet's associated token account for a Token-2022 mint.
pub fn main_account(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[owner.as_ref(), spl_token_2022::ID.as_ref(), mint.as_ref()],
        &ATA_PROGRAM,
    )
    .0
}

#[program]
pub mod jisr_hook {
    use super::*;

    /// Write a coin's list of extra accounts: its market vault. Called by the Jisr program inside
    /// `create_coin`, signed by the coin's mint authority (the market).
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        let mint_info = ctx.accounts.mint.to_account_info();
        {
            let data = mint_info.try_borrow_data()?;
            let mint = StateWithExtensions::<spl_token_2022::state::Mint>::unpack(&data)
                .map_err(|_| HookError::NotACoin)?;
            require!(
                mint.base.mint_authority == COption::Some(ctx.accounts.mint_authority.key()),
                HookError::NotMintAuthority
            );
        }
        require!(*mint_info.owner == spl_token_2022::ID, HookError::NotACoin);
        let mint = ctx.accounts.mint.key();
        let vault = main_account(&ctx.accounts.mint_authority.key(), &mint);
        require_keys_eq!(ctx.accounts.vault.key(), vault, HookError::WrongVault);

        // the market's owner is the Jisr program, which keeps each wallet's stamp (when it last bought this coin)
        let jisr = *ctx.accounts.mint_authority.owner;
        let metas = [
            ExtraAccountMeta::new_with_pubkey(&vault, false, false)?,
            ExtraAccountMeta::new_with_pubkey(&ctx.accounts.mint_authority.key(), false, false)?,
            ExtraAccountMeta::new_with_pubkey(&jisr, false, false)?,
            // the source owner's stamp: ["stamp", mint, owner of the source account], owned by account 7 (Jisr)
            ExtraAccountMeta::new_external_pda_with_seeds(
                7,
                &[
                    Seed::Literal { bytes: jisr_math::STAMP_SEED.to_vec() },
                    Seed::AccountKey { index: 1 },
                    Seed::AccountData { account_index: 0, data_index: 32, length: 32 },
                ],
                false,
                false,
            )?,
        ];
        let size = ExtraAccountMetaList::size_of(metas.len())?;
        let (address, bump) =
            Pubkey::find_program_address(&[EXTRA_METAS_SEED, mint.as_ref()], ctx.program_id);
        require_keys_eq!(
            ctx.accounts.extra_metas.key(),
            address,
            HookError::WrongVault
        );
        let lamports = Rent::get()?.minimum_balance(size);
        invoke_signed(
            &system_instruction::create_account(
                &ctx.accounts.payer.key(),
                &address,
                lamports,
                size as u64,
                ctx.program_id,
            ),
            &[
                ctx.accounts.payer.to_account_info(),
                ctx.accounts.extra_metas.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
            &[&[EXTRA_METAS_SEED, mint.as_ref(), &[bump]]],
        )?;
        ExtraAccountMetaList::init::<ExecuteInstruction>(
            &mut ctx.accounts.extra_metas.try_borrow_mut_data()?,
            &metas,
        )?;
        Ok(())
    }

    /// Token-2022 calls the interface's `Execute`, which has its own instruction number; it arrives here.
    pub fn fallback<'info>(
        program_id: &Pubkey,
        accounts: &'info [AccountInfo<'info>],
        data: &[u8],
    ) -> Result<()> {
        match TransferHookInstruction::unpack(data)? {
            TransferHookInstruction::Execute { amount: _ } => execute(program_id, accounts, data),
            _ => Err(ProgramError::InvalidInstructionData.into()),
        }
    }
}

/// Accounts: source, mint, destination, authority, extra-metas list, market vault, market, Jisr program, source owner's stamp.
fn execute(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> Result<()> {
    require!(accounts.len() >= 9, HookError::MissingAccounts);
    let (source, mint, destination, extra_metas, vault, market) = (
        &accounts[0],
        &accounts[1],
        &accounts[2],
        &accounts[4],
        &accounts[5],
        &accounts[6],
    );
    // the list must be this coin's own, written by `initialize`, and the vault the one it names
    let (address, _) =
        Pubkey::find_program_address(&[EXTRA_METAS_SEED, mint.key.as_ref()], program_id);
    require_keys_eq!(*extra_metas.key, address, HookError::WrongVault);
    require_keys_eq!(*extra_metas.owner, *program_id, HookError::WrongVault);
    ExtraAccountMetaList::check_account_infos::<ExecuteInstruction>(
        accounts,
        data,
        program_id,
        &extra_metas.try_borrow_data()?,
    )?;

    // buys and sells: the Jisr program applies the limit itself
    if source.key == vault.key || destination.key == vault.key {
        return Ok(());
    }
    // the creator moves nothing to another wallet until day 64 (whoever signs: owner or delegate)
    {
        let src = source.try_borrow_data()?;
        let from = StateWithExtensions::<spl_token_2022::state::Account>::unpack(&src)
            .map_err(|_| HookError::NotACoin)?;
        let mdata = market.try_borrow_data()?;
        let (creator, launched_at) = creator_of(&mdata)?;
        // a wallet sends nothing to another wallet until HOLD_SLOTS after its last buy (closes the second-wallet sandwich)
        let (jisr, stamp) = (&accounts[7], &accounts[8]);
        if *stamp.owner == *jisr.key && *market.owner == *jisr.key {
            let d = stamp.try_borrow_data()?;
            if d.len() >= 16 {
                let slot = u64::from_le_bytes(d[8..16].try_into().unwrap());
                require!(Clock::get()?.slot >= slot.saturating_add(jisr_math::HOLD_SLOTS), HookError::SameSlot);
            }
        }
        if from.base.owner == creator {
            let now = Clock::get()?.unix_timestamp;
            require!(
                now.saturating_sub(launched_at) >= jisr_math::CREATOR_VEST_SECS,
                HookError::CreatorLocked
            );
        }
    }
    let dest = destination.try_borrow_data()?;
    let account = StateWithExtensions::<spl_token_2022::state::Account>::unpack(&dest)
        .map_err(|_| HookError::NotACoin)?;
    require_keys_eq!(account.base.mint, *mint.key, HookError::NotACoin);
    require_keys_eq!(
        *destination.key,
        main_account(&account.base.owner, mint.key),
        HookError::NotMainAccount
    );
    require!(
        account.base.amount <= jisr_math::MAX_WALLET,
        HookError::WalletLimit
    );
    Ok(())
}

/// The creator and the launch time, read from the coin's Jisr market account (the account named in the
/// list, so it is the coin's own market). Layout: 8-byte discriminator, creator, coin mint, index,
/// sale price, floor price, six u64 amounts, two one-byte flags, name, symbol, details (each a u32
/// length and bytes), protected total, then the launch time.
pub fn creator_of(data: &[u8]) -> Result<(Pubkey, i64)> {
    let bad = || error!(HookError::WrongVault);
    let creator = Pubkey::try_from(data.get(8..40).ok_or_else(bad)?).map_err(|_| bad())?;
    let mut at = 8 + 32 + 32 + 8 + 16 + 16 + 6 * 8 + 1 + 1;
    for _ in 0..3 {
        let len = u32::from_le_bytes(data.get(at..at + 4).ok_or_else(bad)?.try_into().unwrap()) as usize;
        at = at.checked_add(4 + len).ok_or_else(bad)?;
    }
    at += 8; // protected total
    let launched_at = i64::from_le_bytes(data.get(at..at + 8).ok_or_else(bad)?.try_into().unwrap());
    Ok((creator, launched_at))
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// The coin's mint authority; must sign.
    pub mint_authority: Signer<'info>,
    /// CHECK: a Token-2022 mint whose authority is `mint_authority`; checked in the instruction.
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the coin's market vault: the mint authority's associated token account; checked in the instruction.
    pub vault: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts, created here at its derived address.
    #[account(mut)]
    pub extra_metas: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[error_code]
pub enum HookError {
    #[msg("One wallet can hold 2.5% of supply at most")]
    WalletLimit,
    #[msg("Coins can only be sent to a wallet's main account for this coin")]
    NotMainAccount,
    #[msg("Not a Jisr coin account")]
    NotACoin,
    #[msg("Only the coin's mint authority can set its transfer check")]
    NotMintAuthority,
    #[msg("Wrong market vault or extra account list")]
    WrongVault,
    #[msg("Missing accounts for the transfer check")]
    MissingAccounts,
    #[msg("The creator cannot move coins to another wallet until day 64 after launch")]
    CreatorLocked,
    #[msg("A wallet can send a coin to another wallet only about 4 seconds (10 slots) after buying it")]
    SameSlot,
}
