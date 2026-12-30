// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IFeed} from "./IFeed.sol";

/// @title Staddle
/// @notice Holds the public half of a steady balance. The other half stays in the
/// owner's own shielded ZEC wallet, which this contract never sees.
///
/// A holder puts dollars here and names how much ZEC they keep. The contract then
/// carries a bet against exactly that much ZEC: what their coins lose, the bet
/// gains, and the other way round. The other side is a pool of dollars whose
/// suppliers want ZEC's ups and downs and are paid a yearly rate for taking them.
///
/// Two rules keep it solvent without anyone's judgement:
///  - every bet is covered in full by pool dollars, as if ZEC went to zero;
///  - when a holder's dollars run low, anyone may shrink the bet for a small tip.
///
/// There is no owner, no admin key and no way to change the numbers below.
contract Staddle is ERC20, EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 private constant ONE = 1e18;

    /// Yearly rate on the bet when the whole pool is in use. It falls in a straight
    /// line to nothing when none of it is.
    uint256 public constant TOP_RATE = 0.1e18;
    /// Taken once from the size of a new or larger bet.
    uint256 public constant OPEN_FEE = 0.001e18;
    /// Below this share of the bet, a holder's dollars are running low.
    uint256 public constant LOW = 0.35e18;
    /// A bet is opened, or shrunk back, to at least this share.
    uint256 public constant SAFE = 0.5e18;
    /// Paid to whoever shrinks a bet, from the part that is closed.
    uint256 public constant TIP = 0.001e18;
    /// A price older than this can't open, shrink or close a bet ...
    uint256 public constant FRESH = 2 minutes;
    /// ... unless the feed has been silent this long. Then holders may leave at the
    /// last known price, so a dead feed can't lock anyone in.
    uint256 public constant SILENT = 1 days;

    bytes32 private constant HOLD_TYPE =
        keccak256("Hold(address owner,uint256 zec,uint256 nonce,uint256 deadline)");
    bytes32 private constant RELEASE_TYPE =
        keccak256("Release(address owner,address to,uint256 nonce,uint256 deadline)");

    struct Keep {
        uint256 zec; // how much shielded ZEC the owner wants held steady
        uint256 bet; // how much of it is covered now
        uint256 dollars; // the owner's money here, up to the last settlement
        uint256 entry; // dollar size of the bet at the last settlement
        uint256 rateMark; // the running rate at the last settlement
    }

    IERC20 public immutable dollar;
    IFeed public immutable feed;
    address public immutable treasury;

    mapping(address => Keep) public keeps;
    mapping(address => uint256) public nonces;

    /// Dollars that belong to the pool, before open bets are counted.
    uint256 public poolCash;
    /// Sum of every keep's bet, entry, and entry times its rate mark.
    uint256 public totalBet;
    uint256 public totalEntry;
    uint256 private _totalEntryMark;

    uint256 private _rateSum;
    uint256 private _ratedAt;

    event Held(address indexed owner, uint256 zec, uint256 bet, uint256 dollars, uint256 price);
    event Refilled(address indexed owner, uint256 added, uint256 bet, uint256 dollars, uint256 price);
    event Trimmed(address indexed owner, address indexed by, uint256 bet, uint256 dollars, uint256 price, uint256 tip);
    event Released(address indexed owner, address indexed to, uint256 dollars, uint256 price);
    event Supplied(address indexed by, uint256 dollars, uint256 shares);
    event Withdrawn(address indexed by, uint256 dollars, uint256 shares);

    error Expired();
    error BadSignature();
    error StalePrice();
    error NothingHeld();
    error NotLow();
    error PoolInUse();
    error Zero();

    constructor(IERC20 dollar_, IFeed feed_, address treasury_)
        ERC20("Staddle Pool Share", "stPOOL")
        EIP712("Staddle", "1")
    {
        dollar = dollar_;
        feed = feed_;
        treasury = treasury_;
        _ratedAt = block.timestamp;
    }

    // ------------------------------------------------------------------ holders

    /// @notice Start holding, or change how much ZEC is held steady. Whoever calls
    /// pays the dollars in; the owner's signature says how much ZEC to cover.
    /// @dev Never reverts for lack of room: the money is already on its way, so the
    /// bet is opened as far as it can be and the rest is shown as uncovered.
    function hold(
        address owner,
        uint256 zec,
        uint256 dollars,
        uint256 deadline,
        bytes calldata sig,
        bytes calldata priceUpdate
    ) external nonReentrant {
        if (zec == 0) revert Zero();
        _check(owner, keccak256(abi.encode(HOLD_TYPE, owner, zec, _useNonce(owner), deadline)), deadline, sig);
        uint256 price = _price(priceUpdate, false);
        Keep storage k = _settle(owner, price);
        k.zec = zec;
        _take(k, dollars);
        _reach(k, price);
        emit Held(owner, zec, k.bet, k.dollars, price);
    }

    /// @notice Add dollars to a keep. Anyone may; the bet grows back as far as it can.
    function refill(address owner, uint256 dollars, bytes calldata priceUpdate) external nonReentrant {
        if (keeps[owner].zec == 0) revert NothingHeld();
        uint256 price = _price(priceUpdate, false);
        Keep storage k = _settle(owner, price);
        _take(k, dollars);
        _reach(k, price);
        emit Refilled(owner, dollars, k.bet, k.dollars, price);
    }

    /// @notice Shrink a bet whose dollars are running low. Open to anyone, for a tip.
    function trim(address owner, bytes calldata priceUpdate) external nonReentrant returns (uint256 tip) {
        uint256 price = _price(priceUpdate, false);
        if (keeps[owner].bet == 0) revert NothingHeld();
        Keep storage k = _settle(owner, price);
        uint256 size = k.bet.mulDiv(price, ONE);
        // A bet that ran past all its dollars was already closed when it was settled.
        if (k.bet != 0 && k.dollars >= size.mulDiv(LOW, ONE)) revert NotLow();

        uint256 safeBet = k.dollars.mulDiv(ONE, SAFE).mulDiv(ONE, price);
        uint256 closed = k.bet - Math.min(safeBet, k.bet);
        tip = Math.min(closed.mulDiv(price, ONE).mulDiv(TIP, ONE), k.dollars);
        k.dollars -= tip;
        _setBet(k, k.bet - closed, price);
        if (tip != 0) dollar.safeTransfer(msg.sender, tip);
        emit Trimmed(owner, msg.sender, k.bet, k.dollars, price, tip);
    }

    /// @notice Stop holding and send all the dollars out. The owner calls, or anyone
    /// calls with the owner's signature naming where the money goes.
    function release(address owner, address to, uint256 deadline, bytes calldata sig, bytes calldata priceUpdate)
        external
        nonReentrant
        returns (uint256 dollars)
    {
        if (msg.sender != owner) {
            _check(owner, keccak256(abi.encode(RELEASE_TYPE, owner, to, _useNonce(owner), deadline)), deadline, sig);
        }
        if (keeps[owner].zec == 0) revert NothingHeld();
        uint256 price = _price(priceUpdate, true);
        Keep storage k = _settle(owner, price);
        dollars = k.dollars;
        _setBet(k, 0, price);
        delete keeps[owner];
        dollar.safeTransfer(to, dollars);
        emit Released(owner, to, dollars, price);
    }

    // --------------------------------------------------------------------- pool

    /// @notice Put dollars on the rising side and earn the holders' rate.
    function supply(uint256 dollars, bytes calldata priceUpdate) external nonReentrant returns (uint256 shares) {
        uint256 price = _price(priceUpdate, false);
        shares = dollars.mulDiv(totalSupply() + 1e6, poolValue(price) + 1);
        if (shares == 0) revert Zero();
        _accrue();
        poolCash += dollars;
        dollar.safeTransferFrom(msg.sender, address(this), dollars);
        _mint(msg.sender, shares);
        emit Supplied(msg.sender, dollars, shares);
    }

    /// @notice Take dollars back out. What covers open bets has to stay.
    function withdraw(uint256 shares, bytes calldata priceUpdate) external nonReentrant returns (uint256 dollars) {
        uint256 price = _price(priceUpdate, true);
        dollars = shares.mulDiv(poolValue(price) + 1, totalSupply() + 1e6);
        if (dollars == 0) revert Zero();
        _accrue();
        if (dollars > room()) revert PoolInUse();
        _burn(msg.sender, shares);
        poolCash -= dollars;
        dollar.safeTransfer(msg.sender, dollars);
        emit Withdrawn(msg.sender, dollars, shares);
    }

    // -------------------------------------------------------------------- views

    /// @notice Dollars of new bets the pool can still cover in full.
    function room() public view returns (uint256) {
        return poolCash > totalEntry ? poolCash - totalEntry : 0;
    }

    /// @notice The yearly rate holders pay the pool now, 18 decimals.
    function rate() public view returns (uint256) {
        if (poolCash == 0 || totalEntry == 0) return 0;
        return Math.min(totalEntry.mulDiv(TOP_RATE, poolCash), TOP_RATE);
    }

    /// @notice What the pool is worth if every bet were settled at `price`.
    function poolValue(uint256 price) public view returns (uint256) {
        uint256 plus = poolCash + totalBet.mulDiv(price, ONE) + _carryOwed();
        return plus > totalEntry ? plus - totalEntry : 0;
    }

    /// @notice A keep's dollars and cover if it were settled at `price`.
    function worth(address owner, uint256 price) external view returns (uint256 dollars, uint256 bet, uint256 zec) {
        Keep storage k = keeps[owner];
        (dollars,) = _outcome(k, price);
        return (dollars, k.bet, k.zec);
    }

    /// @notice Whether anyone may shrink this keep's bet at `price`.
    function isLow(address owner, uint256 price) external view returns (bool) {
        Keep storage k = keeps[owner];
        (uint256 dollars,) = _outcome(k, price);
        return k.bet != 0 && dollars < k.bet.mulDiv(price, ONE).mulDiv(LOW, ONE);
    }

    // ---------------------------------------------------------------- internals

    function _price(bytes calldata priceUpdate, bool leaving) private returns (uint256 price) {
        feed.update(priceUpdate);
        uint256 at;
        (price, at) = feed.latest();
        uint256 age = block.timestamp > at ? block.timestamp - at : 0;
        if (age > FRESH && !(leaving && age > SILENT)) revert StalePrice();
    }

    function _useNonce(address owner) private returns (uint256) {
        return nonces[owner]++;
    }

    function _check(address owner, bytes32 structHash, uint256 deadline, bytes calldata sig) private view {
        if (block.timestamp > deadline) revert Expired();
        if (!SignatureChecker.isValidSignatureNow(owner, _hashTypedDataV4(structHash), sig)) revert BadSignature();
    }

    function _rateNow() private view returns (uint256) {
        return _rateSum + rate().mulDiv(block.timestamp - _ratedAt, 365 days);
    }

    function _accrue() private {
        _rateSum = _rateNow();
        _ratedAt = block.timestamp;
    }

    function _carryOwed() private view returns (uint256) {
        uint256 gross = totalEntry.mulDiv(_rateNow(), ONE);
        return gross > _totalEntryMark ? gross - _totalEntryMark : 0;
    }

    /// @dev The keep's dollars after its bet is counted, and what the pool ends with
    /// from this bet: `paid` is negative when the pool pays the holder.
    function _outcome(Keep storage k, uint256 price) private view returns (uint256 dollars, int256 paid) {
        uint256 size = k.bet.mulDiv(price, ONE);
        uint256 carry = k.entry.mulDiv(_rateNow() - k.rateMark, ONE);
        uint256 plus = k.dollars + k.entry;
        uint256 minus = size + carry;
        dollars = plus > minus ? plus - minus : 0;
        paid = int256(k.dollars) - int256(dollars);
    }

    /// @dev Turn the open bet's gain or loss into dollars and restart it at `price`.
    function _settle(address owner, uint256 price) private returns (Keep storage k) {
        _accrue();
        k = keeps[owner];
        if (k.bet != 0) {
            (uint256 dollars, int256 paid) = _outcome(k, price);
            k.dollars = dollars;
            poolCash = paid >= 0 ? poolCash + uint256(paid) : poolCash - uint256(-paid);
            // With nothing left behind it, the bet can't be allowed to run on.
            _setBet(k, dollars == 0 ? 0 : k.bet, price);
        }
    }

    function _setBet(Keep storage k, uint256 bet, uint256 price) private {
        uint256 entry = bet.mulDiv(price, ONE);
        totalBet = totalBet - k.bet + bet;
        totalEntry = totalEntry - k.entry + entry;
        _totalEntryMark = _totalEntryMark - k.entry.mulDiv(k.rateMark, ONE) + entry.mulDiv(_rateSum, ONE);
        k.bet = bet;
        k.entry = entry;
        k.rateMark = _rateSum;
    }

    /// @dev Grow or cut the bet to the ZEC named, within what the holder's dollars and
    /// the pool can carry.
    function _reach(Keep storage k, uint256 price) private {
        uint256 bet = k.zec;
        if (bet > k.bet) {
            uint256 byDollars = k.dollars.mulDiv(ONE, SAFE + OPEN_FEE).mulDiv(ONE, price);
            uint256 byRoom = k.bet + room().mulDiv(ONE, price);
            bet = Math.max(Math.min(bet, Math.min(byDollars, byRoom)), k.bet);
            uint256 fee = Math.min((bet - k.bet).mulDiv(price, ONE).mulDiv(OPEN_FEE, ONE), k.dollars);
            if (fee != 0) {
                k.dollars -= fee;
                dollar.safeTransfer(treasury, fee);
            }
        }
        _setBet(k, bet, price);
    }

    function _take(Keep storage k, uint256 dollars) private {
        if (dollars == 0) return;
        k.dollars += dollars;
        dollar.safeTransferFrom(msg.sender, address(this), dollars);
    }
}
