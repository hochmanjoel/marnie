/** All recognized user intents that the router can dispatch to handlers. */
export type Intent =
  | "capture"
  | "complete"
  | "feedback"
  | "list"
  | "edit"
  | "delete"
  | "product_feedback"
  | "undo"
  | "sync"
  | "help"
  | "version"
  | "conversation";
