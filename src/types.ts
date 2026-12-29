/**
 * Shared types for the Auction Manager.
 */

export type AgentId =
  | "MI" | "CSK" | "RCB" | "DC" | "KKR"
  | "RR" | "PBKS" | "SRH" | "LSG" | "GT";

export const ALL_AGENT_IDS: readonly AgentId[] = [
  "MI", "CSK", "RCB", "DC", "KKR", "RR", "PBKS", "SRH", "LSG", "GT",
];

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && (ALL_AGENT_IDS as readonly string[]).includes(value);
}

export type AuctionPhase =
  | "prep"
  | "nominating"
  | "opening_bid"
  | "open_bidding"
  | "closing"
  | "sold"
  | "unsold"
  | "complete";

export type Nationality = "indian" | "overseas";

export interface SquadPlayer {
  playerId: string;
  role: string;
  nationality: Nationality;
  priceLakhs: number;
}

export interface TeamBudget {
  agentId: AgentId;
  budgetRemainingCr: number;
  squad: SquadPlayer[];
  overseasCount: number;
  /** Number of consecutive drops for the current player (triggers withdrawal rule). */
  consecutiveDrops: number;
  /** Whether the team is locked out from bidding on the current player. */
  lockedOut: boolean;
}

export interface AuctionState {
  season?: 2027;
  nominatedBaseLakhs?: number;
  settledLots?: number;
  auctionId: string;
  phase: AuctionPhase;
  /** Seq of the last event applied to this state (0 = no events yet). */
  seq: number;
  /** Set by auction.paused / auction.resumed events. */
  paused: boolean;
  nominatedPlayerId: string | null;
  nominatedPlayerRole: string | null;
  nominatedPlayerNationality: Nationality | null;
  currentBidLakhs: number;
  currentBidder: AgentId | null;
  /** Active bidders in the two-bidder protocol (at most 2). */
  activeBidders: AgentId[];
  standbyQueue: AgentId[];
  teams: Record<AgentId, TeamBudget>;
  seed: string;
}

export interface RuleViolation {
  ruleId: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export const COMMAND_TYPES = [
  "StartAuction",
  "NominatePlayer",
  "SelectBidders",
  "PlaceBid",
  "DropBid",
  "ClosePlayer",
  "OpenHumanBidWindow",
  "PauseAuction",
  "ResumeAuction",
  "CompleteAuction",
] as const;

export type CommandType = (typeof COMMAND_TYPES)[number];

export function isCommandType(value: unknown): value is CommandType {
  return typeof value === "string" && (COMMAND_TYPES as readonly string[]).includes(value);
}

export interface Command {
  type: CommandType;
  clientId: string;
  seq: number;
  auctionId: string;
  payload: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Events (append-only log)
// ---------------------------------------------------------------------------

export type EventType =
  | "auction.started"
  | "player.nominated"
  | "bidders.selected"
  | "opening_bid.placed"
  | "bid.placed"
  | "bid.dropped"
  | "player.sold"
  | "player.unsold"
  | "human.bid_window_open"
  | "auction.paused"
  | "auction.resumed"
  | "auction.complete"
  | "rule.violation"
  | "agent.timeout";

export interface AuctionEvent {
  eventId: string;
  auctionId: string;
  seq: number;
  type: EventType;
  agentId: AgentId | null;
  payload: Record<string, unknown>;
  timestamp: string;
}

/** Lifecycle status mirrored into auction_sessions.status. */
export type SessionStatus = "prep" | "active" | "paused" | "ended";
