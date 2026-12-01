import { tool } from "../src/agent/names.js";
import type { Problem } from "../src/agent/problems.js";

export type Controller = "payer" | "worker" | "profile owner" | "program" | "rpc node" | "faucet service";

export type Rule = "untrusted" | "sanitized" | "hashed" | "checked";

export type Carried = { readonly from: readonly Controller[]; readonly rule: Rule };

export type Source = "own" | Carried;

const payer = (rule: Rule): Carried => ({ from: ["payer"], rule });
const worker = (rule: Rule): Carried => ({ from: ["worker"], rule });
const profileOwner = (rule: Rule): Carried => ({ from: ["profile owner"], rule });
const faucet = (rule: Rule): Carried => ({ from: ["faucet service"], rule });
const LOGS: Carried = { from: ["program", "rpc node"], rule: "sanitized" };
const FAILURE: Carried = { from: ["rpc node", "program"], rule: "sanitized" };
const SIGNATURE: Carried = { from: ["rpc node"], rule: "checked" };

const DELIVERIES: Readonly<Record<string, Carried>> = { spec_hash: payer("hashed"), "announcements[].commitment": worker("hashed") };
const RECEIPT_CARRIED: Readonly<Record<string, Carried>> = { delivered_sha256: worker("hashed"), "held[].close": SIGNATURE };

export const CARRIED: Readonly<Record<string, Readonly<Record<string, Carried>>>> = {
  [tool("get_spec")]: {
    url: payer("sanitized"),
    text: payer("untrusted"),
    sha256: payer("hashed"),
    "judge_run.image": payer("untrusted"),
    "judge_run.run": payer("untrusted"),
    "judge_run.memory": payer("untrusted"),
    "judge_run.cpus": payer("untrusted"),
    "judge_run.check_sha256": payer("hashed"),
    judge_run_refused: payer("sanitized"),
    judge_review_refused: payer("sanitized"),
    "judge_diff.tests[]": payer("sanitized"),
    "judge_diff.fixtures[]": payer("sanitized"),
    "judge_diff.allow[]": payer("sanitized"),
    judge_diff_refused: payer("sanitized"),
    node_memory: payer("untrusted"),
    node_cpus: payer("untrusted"),
  },
  [tool("wallet_setup")]: { "faucet.refused": faucet("sanitized") },
  [tool("wallet_fetch_work")]: { url: worker("sanitized"), untrusted_text: worker("untrusted"), sha256: worker("hashed"), "first.commitment": worker("hashed") },
  [tool("wallet_judge_work")]: { sha256: worker("hashed"), "cases.failures[].detail": worker("sanitized"), "host.failures[].detail": worker("sanitized"), reason: worker("sanitized"), "diff.findings[].file": worker("sanitized"), "diff.findings[].removed[]": worker("sanitized"), "diff.findings[].added[]": worker("sanitized"), "diff.unreadable": worker("sanitized"), "diff.reason": worker("sanitized") },
  [tool("wallet_worker")]: { brief: payer("sanitized") },
  [tool("find_jobs")]: { "jobs[].spec_url": payer("sanitized"), "jobs[].spec_hash": payer("hashed") },
  [tool("get_profile")]: { "skills[]": profileOwner("sanitized"), endpoint: profileOwner("sanitized"), doc_url: profileOwner("sanitized"), doc_sha256: profileOwner("hashed") },
  [tool("check_delivery")]: DELIVERIES,
  [tool("wallet_check_delivery")]: DELIVERIES,
  [tool("wallet_escrow_plan")]: { untrusted_detail: FAILURE, "pieces[].signature": SIGNATURE },
  [tool("wallet_recurring")]: { untrusted_detail: FAILURE, "orders[].signature": SIGNATURE },
  [tool("wallet_estimate")]: { "fills[].signature": SIGNATURE },
  [tool("wallet_claim_held")]: { "shares[].release": SIGNATURE, "claiming.release": SIGNATURE },
  [tool("wallet_history")]: { "activity[].signature": SIGNATURE, "work[].signature": SIGNATURE, "work[].release": SIGNATURE, "claims[].signature": SIGNATURE },
  [tool("get_receipt")]: RECEIPT_CARRIED,
  [tool("wallet_receipt")]: RECEIPT_CARRIED,
  [tool("prepare_create")]: { "prepared.logs[]": LOGS },
  [tool("prepare_cancel")]: { "prepared.logs[]": LOGS },
  [tool("prepare_deliver")]: { "prepared.logs[]": LOGS },
  [tool("prepare_crank")]: { "prepared.logs[]": LOGS },
  [tool("prepare_mandate")]: { "prepared.logs[]": LOGS },
  [tool("prepare_revoke_mandate")]: { "prepared.logs[]": LOGS, "cancels[].logs[]": LOGS },
  [tool("prepare_agent_create")]: { "prepared.logs[]": LOGS },
  [tool("prepare_signed_intent")]: { "setup.logs[]": LOGS },
};

export const COMMON_CARRIED: Readonly<Record<string, Carried>> = { signature: SIGNATURE };

export const COMMON_OWN: readonly string[] = [
  "next",
  "spec_mirror_url",
  "spec_not_published",
  "summary[]",
  "warnings[]",
  "approval",
  "message_hash",
  "digest",
  "skipped[].why",
  "skipped[].reason",
  "unreadable[].reason",
  "prepared.transaction",
  "unchecked.reason",
  "unchecked.warning",
];

const RECEIPT = ["standing_note", "paid", "stake_returned", "delivered_salt", "held[].amount", "withheld[].role", "withheld[].amount"];

export const OWN: Readonly<Record<string, readonly string[]>> = {
  [tool("wallet_setup")]: ["keypair", "url", "confirm_url", "settings", "settings_backup", "sol", "explorer", "hint", "airdrop", "faucet.lamports", "faucet.signature", "why", "other_ways[]", "notice[]", "update.version", "update.command", "update.after"],
  [tool("wallet_balance")]: ["sol", "explorer", "tokens[].name", "tokens[].balance", "update.version", "update.command", "update.after"],
  [tool("wallet_estimate")]: ["fills[].sold", "fills[].received", "fills[].agent_paid.amount", "fills[].relayer_paid.amount", "fills[].withheld[].role", "fills[].withheld[].amount", "receive_at_best", "receive_at_median", "receive_at_latest"],
  [tool("wallet_swap")]: ["min_receive", "start_receive"],
  [tool("wallet_recurring")]: ["start_receive", "min_receive"],
  [tool("wallet_escrow_plan")]: ["pieces[].name", "pieces[].amount", "pieces[].spec_hash", "pieces[].spec_url", "pieces[].spec_mirror_url", "pieces[].spec_not_published", "total"],
  [tool("wallet_seal_spec")]: ["sealed", "sha256", "sealed_sha256"],
  [tool("wallet_attest")]: ["paid", "fee", "withheld", "fees[].amount", "delivered_sha256"],
  [tool("wallet_attest_split")]: ["envelope", "paid[].amount", "net", "fee", "withheld", "fees[].amount", "delivered_sha256"],
  [tool("wallet_committee_vote")]: ["vote.signature", "envelope", "paid[].amount"],
  [tool("wallet_committee_release")]: ["envelope", "paid[].amount", "cosign.signature"],
  [tool("wallet_deliver")]: ["sha256", "url", "commitment"],
  [tool("wallet_check_delivery")]: ["announcements[].state", "mine[].state"],
  [tool("wallet_fetch_work")]: ["refused.message"],
  [tool("wallet_judge_work")]: ["engine.wasm_sha256", "engine.commit", "receipt", "fail_receipt", "receipt_refused"],
  [tool("wallet_reject")]: ["vote.signature", "digest", "approval"],
  [tool("wallet_review")]: ["spec_sha256", "delivered_sha256", "statement_sha256", "review"],
  [tool("wallet_refute")]: ["sha256"],
  [tool("wallet_reclaim")]: ["reasons[].reason"],
  [tool("wallet_claim_held")]: ["shares[].amount", "shares[].token", "claiming.amount", "claiming.token"],
  [tool("wallet_wait")]: ["received", "paid_out", "token", "agent_paid.amount", "relayer_paid.amount", "withheld[].role", "withheld[].amount"],
  [tool("wallet_receipt")]: RECEIPT,
  [tool("wallet_intents")]: ["intents[].summary[]"],
  [tool("wallet_history")]: [
    "activity[].kind",
    "activity[].sold",
    "activity[].sell_token",
    "activity[].received",
    "activity[].receive_token",
    "activity[].returned",
    "activity[].returned_in",
    "activity[].agent_paid.amount",
    "activity[].relayer_paid.amount",
    "activity[].withheld[].role",
    "activity[].withheld[].amount",
    "work[].amount",
    "work[].token",
    "work[].held",
    "work[].returned",
    "work[].returned_in",
    "claims[].stake",
    "profit.token",
    "profit.received",
    "profit.paid_out",
    "profit.fees",
    "profit.fees_sol",
    "profit.rent_sol",
    "profit.difference",
  ],
  [tool("wallet_unwrap")]: ["wrapped", "rent"],
  [tool("wallet_worker")]: ["funding", "keypair", "returned", "kept[]"],
  [tool("list_intents")]: ["intents[].summary[]"],
  [tool("get_balances")]: ["sol", "tokens[].balance_tokens"],
  [tool("find_jobs")]: ["jobs[].pays", "jobs[].net_pay", "jobs[].freeze_warning", "more"],
  [tool("get_spec")]: ["text_warning", "freeze_warning"],
  [tool("hash")]: ["sha256"],
  [tool("prepare_deliver")]: ["sha256", "url", "commitment"],
  [tool("check_delivery")]: ["announcements[].state"],
  [tool("get_receipt")]: RECEIPT,
  [tool("get_reputation")]: ["reason", "backed_sol", "feedback.average", "records[].refuted_by", "trust.score", "trust.paths[].trust", "trust.reason"],
  [tool("get_profile")]: ["encryption_key"],
  [tool("prepare_signed_intent")]: ["message", "submit.spec_url", "setup.transaction"],
  [tool("prepare_revoke_mandate")]: ["cancels[].transaction"],
};

export const REFUSAL_FIELDS: { readonly [K in keyof Required<Problem>]: Source } = {
  code: "own",
  retryable: "own",
  hint: "own",
  programError: "own",
  program: "own",
  issues: "own",
  logs: LOGS,
  signature: SIGNATURE,
  untrustedDetail: { from: ["payer", "worker", "rpc node", "program"], rule: "sanitized" },
  wrote: "own",
};

export function sourceOf(name: string, path: string): Source | undefined {
  const carried = CARRIED[name]?.[path] ?? COMMON_CARRIED[path];
  if (carried !== undefined) {
    return carried;
  }
  return COMMON_OWN.includes(path) || (OWN[name] ?? []).includes(path) ? "own" : undefined;
}
