use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, TransferChecked};
declare_id!("6CMvuQ1UEHcXTWgdWPMr3iprZ1wwjGN12eGGa8KRacaQ");

pub const MAX_HARD_FEE_BPS: u16 = 1000;
pub const MAX_MATCH_DURATION_SEC: i64 = 30 * 86400;
pub const USDC: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
pub const USDT: Pubkey = pubkey!("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB");

#[program]
pub mod b4b_escrow {
    use super::*;
    pub fn init_config(
        ctx: Context<InitConfig>,
        resolver: Pubkey,
        treasury: Pubkey,
        max_fee_bps: u16,
    ) -> Result<()> {
        require!(
            resolver != Pubkey::default() && treasury != Pubkey::default(),
            EscError::WrongRecipient
        );
        require!(max_fee_bps <= MAX_HARD_FEE_BPS, EscError::FeeTooHigh);
        ctx.accounts.config.set_inner(Config {
            admin: ctx.accounts.admin.key(),
            resolver_authority: resolver,
            treasury,
            max_fee_bps,
            paused: false,
            bump: ctx.bumps.config,
        });
        Ok(())
    }
    pub fn set_allowed_mint(ctx: Context<SetMint>, enabled: bool) -> Result<()> {
        let mint = &ctx.accounts.mint;
        require!(mint.decimals == 6, EscError::InvalidAmount);
        // Production binaries accept only the canonical stablecoins.
        #[cfg(not(feature = "test-mints"))]
        require!(
            mint.key() == USDC || mint.key() == USDT,
            EscError::MintNotAllowed
        );
        ctx.accounts.allowed.set_inner(AllowedMint {
            mint: mint.key(),
            enabled,
            bump: ctx.bumps.allowed,
        });
        Ok(())
    }
    pub fn set_paused(ctx: Context<Pause>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        Ok(())
    }
    pub fn create_and_deposit(
        ctx: Context<Create>,
        id: [u8; 32],
        amount: u64,
        fee: u16,
        join_deadline: i64,
        resolve_deadline: i64,
        expected: Option<Pubkey>,
    ) -> Result<()> {
        let a = ctx.accounts;
        let now = Clock::get()?.unix_timestamp;
        require!(!a.config.paused, EscError::ProtocolPaused);
        require!(a.allowed.enabled, EscError::MintNotAllowed);
        require!(
            amount > 0 && amount <= u64::MAX / 2 && a.mint.decimals == 6,
            EscError::InvalidAmount
        );
        require!(
            fee <= a.config.max_fee_bps && fee <= MAX_HARD_FEE_BPS,
            EscError::FeeTooHigh
        );
        require!(
            now < join_deadline
                && join_deadline < resolve_deadline
                && resolve_deadline
                    <= now
                        .checked_add(MAX_MATCH_DURATION_SEC)
                        .ok_or(EscError::MathOverflow)?,
            EscError::InvalidDeadline
        );
        require!(
            expected != Some(a.creator.key()) && expected != Some(Pubkey::default()),
            EscError::SelfMatchNotAllowed
        );
        a.escrow.set_inner(MatchEscrow {
            match_id: id,
            creator: a.creator.key(),
            opponent: Pubkey::default(),
            expected_opponent: expected,
            mint: a.mint.key(),
            token_program: a.token_program.key(),
            treasury: a.config.treasury,
            resolver_authority: a.config.resolver_authority,
            stake_amount: amount,
            fee_bps: fee,
            status: Status::Open,
            claimable_creator: 0,
            claimable_opponent: 0,
            claimable_fee: 0,
            join_deadline,
            resolve_deadline,
            bump: ctx.bumps.escrow,
            vault_bump: ctx.bumps.vault,
        });
        deposit(
            &a.source,
            &mut a.vault,
            &a.mint,
            &a.creator,
            &a.token_program,
            amount,
        )
    }
    pub fn join_and_deposit(ctx: Context<Join>) -> Result<()> {
        let a = ctx.accounts;
        require!(!a.config.paused, EscError::ProtocolPaused);
        require!(a.allowed.enabled, EscError::MintNotAllowed);
        let e = &mut a.escrow;
        require!(e.status == Status::Open, EscError::InvalidStatus);
        require!(
            Clock::get()?.unix_timestamp <= e.join_deadline,
            EscError::JoinWindowExpired
        );
        require!(a.opponent.key() != e.creator, EscError::SelfMatchNotAllowed);
        require!(
            e.expected_opponent.map_or(true, |k| k == a.opponent.key()),
            EscError::WrongOpponent
        );
        e.opponent = a.opponent.key();
        e.status = Status::Funded;
        deposit(
            &a.source,
            &mut a.vault,
            &a.mint,
            &a.opponent,
            &a.token_program,
            e.stake_amount,
        )
    }
    pub fn cancel_open(ctx: Context<Cancel>) -> Result<()> {
        let e = &mut ctx.accounts.escrow;
        require!(e.status == Status::Open, EscError::InvalidStatus);
        require!(
            Clock::get()?.unix_timestamp > e.join_deadline,
            EscError::CannotCancelYet
        );
        e.status = Status::Cancelled;
        e.claimable_creator = e.stake_amount;
        Ok(())
    }
    pub fn resolve_match(ctx: Context<Resolve>, outcome: Outcome) -> Result<()> {
        let e = &mut ctx.accounts.escrow;
        require!(e.status == Status::Funded, EscError::InvalidStatus);
        require!(
            Clock::get()?.unix_timestamp <= e.resolve_deadline,
            EscError::ResolveWindowExpired
        );
        (e.claimable_creator, e.claimable_opponent, e.claimable_fee) =
            split(e.stake_amount, e.fee_bps, outcome)?;
        e.status = Status::Resolved;
        Ok(())
    }
    pub fn trigger_timeout_refund(ctx: Context<Timeout>) -> Result<()> {
        let e = &mut ctx.accounts.escrow;
        require!(
            e.status == Status::Funded || e.status == Status::Open,
            EscError::InvalidStatus
        );
        require!(
            Clock::get()?.unix_timestamp > e.resolve_deadline,
            EscError::ResolveWindowActive
        );
        e.claimable_creator = e.stake_amount;
        if e.status == Status::Funded {
            e.claimable_opponent = e.stake_amount;
            e.status = Status::TimeoutRefunded
        } else {
            e.status = Status::Cancelled
        }
        Ok(())
    }
    pub fn claim(ctx: Context<Claim>, role: Role) -> Result<()> {
        let a = ctx.accounts;
        let e = &mut a.escrow;
        require!(e.finished(), EscError::InvalidStatus);
        let (owner, credit) = match role {
            Role::Creator => (e.creator, &mut e.claimable_creator),
            Role::Opponent => (e.opponent, &mut e.claimable_opponent),
            Role::Treasury => (e.treasury, &mut e.claimable_fee),
        };
        require_keys_eq!(owner, a.owner.key(), EscError::WrongRecipient);
        require_keys_eq!(owner, a.destination.owner, EscError::WrongRecipient);
        let amount = core::mem::take(credit);
        require!(amount > 0, EscError::NothingToClaim);
        let seeds: &[&[u8]] = &[b"match", &e.match_id, &[e.bump]];
        token::transfer_checked(
            CpiContext::new_with_signer(
                a.token_program.to_account_info(),
                TransferChecked {
                    from: a.vault.to_account_info(),
                    mint: a.mint.to_account_info(),
                    to: a.destination.to_account_info(),
                    authority: e.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            6,
        )
    }
    pub fn close_match(ctx: Context<Close>) -> Result<()> {
        let a = ctx.accounts;
        let e = &a.escrow;
        require!(
            e.finished()
                && e.claimable_creator == 0
                && e.claimable_opponent == 0
                && e.claimable_fee == 0,
            EscError::UnclaimedFundsRemain
        );
        let seeds: &[&[u8]] = &[b"match", &e.match_id, &[e.bump]];
        // External donations cannot permanently trap rent. No role entitlement remains.
        if a.vault.amount > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(
                    a.token_program.to_account_info(),
                    TransferChecked {
                        from: a.vault.to_account_info(),
                        to: a.destination.to_account_info(),
                        mint: a.mint.to_account_info(),
                        authority: e.to_account_info(),
                    },
                    &[seeds],
                ),
                a.vault.amount,
                6,
            )?;
        }
        token::close_account(CpiContext::new_with_signer(
            a.token_program.to_account_info(),
            CloseAccount {
                account: a.vault.to_account_info(),
                destination: a.creator.to_account_info(),
                authority: e.to_account_info(),
            },
            &[seeds],
        ))
    }
}
fn deposit<'i>(
    src: &Account<'i, TokenAccount>,
    vault: &mut Account<'i, TokenAccount>,
    mint: &Account<'i, Mint>,
    owner: &Signer<'i>,
    program: &Program<'i, Token>,
    amount: u64,
) -> Result<()> {
    let before = vault.amount;
    token::transfer_checked(
        CpiContext::new(
            program.to_account_info(),
            TransferChecked {
                from: src.to_account_info(),
                to: vault.to_account_info(),
                authority: owner.to_account_info(),
                mint: mint.to_account_info(),
            },
        ),
        amount,
        6,
    )?;
    vault.reload()?;
    require!(
        vault.amount.checked_sub(before) == Some(amount),
        EscError::UnexpectedDepositAmount
    );
    Ok(())
}
fn split(stake: u64, bps: u16, result: Outcome) -> Result<(u64, u64, u64)> {
    require!(bps <= MAX_HARD_FEE_BPS, EscError::FeeTooHigh);
    let pot = stake.checked_mul(2).ok_or(EscError::MathOverflow)?;
    let fee = (u128::from(pot) * u128::from(bps) / 10000) as u64;
    let win = pot.checked_sub(fee).ok_or(EscError::MathOverflow)?;
    Ok(match result {
        Outcome::CreatorWins => (win, 0, fee),
        Outcome::OpponentWins => (0, win, fee),
        Outcome::Draw => (stake, stake, 0),
    })
}
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub resolver_authority: Pubkey,
    pub treasury: Pubkey,
    pub max_fee_bps: u16,
    pub paused: bool,
    pub bump: u8,
}
#[account]
#[derive(InitSpace)]
pub struct AllowedMint {
    pub mint: Pubkey,
    pub enabled: bool,
    pub bump: u8,
}
#[account]
pub struct UsedId {}
#[account]
#[derive(InitSpace)]
pub struct MatchEscrow {
    pub match_id: [u8; 32],
    pub creator: Pubkey,
    pub opponent: Pubkey,
    pub expected_opponent: Option<Pubkey>,
    pub mint: Pubkey,
    pub token_program: Pubkey,
    pub treasury: Pubkey,
    pub resolver_authority: Pubkey,
    pub stake_amount: u64,
    pub fee_bps: u16,
    pub status: Status,
    pub claimable_creator: u64,
    pub claimable_opponent: u64,
    pub claimable_fee: u64,
    pub join_deadline: i64,
    pub resolve_deadline: i64,
    pub bump: u8,
    pub vault_bump: u8,
}
impl MatchEscrow {
    fn finished(&self) -> bool {
        matches!(
            self.status,
            Status::Resolved | Status::Cancelled | Status::TimeoutRefunded
        )
    }
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Status {
    Open,
    Funded,
    Resolved,
    Cancelled,
    TimeoutRefunded,
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub enum Outcome {
    CreatorWins,
    OpponentWins,
    Draw,
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub enum Role {
    Creator,
    Opponent,
    Treasury,
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init,payer=admin,space=8+Config::INIT_SPACE,seeds=[b"config"],bump)]
    pub config: Account<'info, Config>,
    #[account(constraint=program.programdata_address()?==Some(program_data.key()))]
    pub program: Program<'info, crate::program::B4bEscrow>,
    #[account(constraint=program_data.upgrade_authority_address==Some(admin.key()))]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct SetMint<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds=[b"config"],bump=config.bump,has_one=admin)]
    pub config: Account<'info, Config>,
    #[account(constraint=*mint.to_account_info().owner==token::ID @ EscError::UnexpectedDepositAmount)]
    pub mint: InterfaceAccount<'info, anchor_spl::token_interface::Mint>,
    #[account(init_if_needed,payer=admin,space=8+AllowedMint::INIT_SPACE,seeds=[b"mint",mint.key().as_ref()],bump)]
    pub allowed: Account<'info, AllowedMint>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Pause<'info> {
    pub admin: Signer<'info>,
    #[account(mut,seeds=[b"config"],bump=config.bump,has_one=admin)]
    pub config: Account<'info, Config>,
}
#[derive(Accounts)]
#[instruction(id:[u8;32])]
pub struct Create<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(seeds=[b"config"],bump=config.bump)]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(seeds=[b"mint",mint.key().as_ref()],bump=allowed.bump,has_one=mint)]
    pub allowed: Account<'info, AllowedMint>,
    #[account(init,payer=creator,space=8,seeds=[b"used",&id[..]],bump)]
    pub used: Account<'info, UsedId>,
    #[account(init,payer=creator,space=8+MatchEscrow::INIT_SPACE,seeds=[b"match",&id[..]],bump)]
    pub escrow: Account<'info, MatchEscrow>,
    #[account(init,payer=creator,seeds=[b"vault",&id[..]],bump,token::mint=mint,token::authority=escrow,token::token_program=token_program)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut,token::mint=mint,token::authority=creator)]
    pub source: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Join<'info> {
    pub opponent: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump,has_one=mint,has_one=token_program)]
    pub escrow: Account<'info, MatchEscrow>,
    pub mint: Account<'info, Mint>,
    #[account(mut,seeds=[b"vault",&escrow.match_id[..]],bump=escrow.vault_bump,token::mint=mint,token::authority=escrow)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut,token::mint=mint,token::authority=opponent)]
    pub source: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    #[account(seeds=[b"config"],bump=config.bump)]
    pub config: Account<'info, Config>,
    #[account(seeds=[b"mint",mint.key().as_ref()],bump=allowed.bump,has_one=mint)]
    pub allowed: Account<'info, AllowedMint>,
}
#[derive(Accounts)]
pub struct Cancel<'info> {
    pub creator: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump,has_one=creator)]
    pub escrow: Account<'info, MatchEscrow>,
}
#[derive(Accounts)]
pub struct Resolve<'info> {
    pub resolver_authority: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump,has_one=resolver_authority)]
    pub escrow: Account<'info, MatchEscrow>,
}
#[derive(Accounts)]
pub struct Timeout<'info> {
    pub caller: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump)]
    pub escrow: Account<'info, MatchEscrow>,
}
#[derive(Accounts)]
pub struct Claim<'info> {
    pub owner: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump,has_one=mint,has_one=token_program)]
    pub escrow: Account<'info, MatchEscrow>,
    pub mint: Account<'info, Mint>,
    #[account(mut,seeds=[b"vault",&escrow.match_id[..]],bump=escrow.vault_bump,token::mint=mint,token::authority=escrow)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut,token::mint=mint)]
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
pub struct Close<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut,seeds=[b"match",&escrow.match_id[..]],bump=escrow.bump,has_one=creator,has_one=mint,has_one=token_program,close=creator)]
    pub escrow: Account<'info, MatchEscrow>,
    pub mint: Account<'info, Mint>,
    #[account(mut,seeds=[b"vault",&escrow.match_id[..]],bump=escrow.vault_bump,token::mint=mint,token::authority=escrow)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut,token::mint=mint,token::authority=creator)]
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[error_code]
pub enum EscError {
    ProtocolPaused,
    MintNotAllowed,
    InvalidAmount,
    FeeTooHigh,
    InvalidDeadline,
    SelfMatchNotAllowed,
    WrongOpponent,
    UnexpectedDepositAmount,
    WrongTokenProgram,
    InvalidStatus,
    JoinWindowExpired,
    CannotCancelYet,
    ResolveWindowExpired,
    ResolveWindowActive,
    WrongRecipient,
    NothingToClaim,
    UnclaimedFundsRemain,
    MathOverflow,
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conservation() {
        for stake in [1, 19_999_999, u64::MAX / 2] {
            for fee in [0, 333, 1000] {
                for outcome in [Outcome::Draw, Outcome::CreatorWins, Outcome::OpponentWins] {
                    let (a, b, c) = split(stake, fee, outcome).unwrap();
                    assert_eq!(a + b + c, stake * 2);
                }
            }
        }
        assert!(split(u64::MAX, 0, Outcome::Draw).is_err());
        assert!(split(1, 1001, Outcome::Draw).is_err());
    }
}
