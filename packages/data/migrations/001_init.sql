CREATE TABLE IF NOT EXISTS events (
  event_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  end_date TEXT NOT NULL,
  enable_neg_risk INTEGER NOT NULL,
  neg_risk_augmented INTEGER NOT NULL,
  raw_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS markets (
  market_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  condition_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  end_date TEXT NOT NULL,
  neg_risk INTEGER NOT NULL,
  neg_risk_augmented INTEGER NOT NULL,
  active INTEGER NOT NULL,
  closed INTEGER NOT NULL,
  accepting_orders INTEGER NOT NULL,
  raw_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(event_id) REFERENCES events(event_id)
);

CREATE TABLE IF NOT EXISTS market_tokens (
  token_id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  is_placeholder INTEGER NOT NULL,
  raw_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(market_id) REFERENCES markets(market_id)
);

CREATE TABLE IF NOT EXISTS trade_intents (
  intent_id TEXT PRIMARY KEY,
  strategy TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  event_id TEXT,
  expected_net_cost REAL NOT NULL,
  payout_coverage REAL NOT NULL,
  min_expected_edge REAL NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  intent_id TEXT,
  correlation_id TEXT NOT NULL,
  token_id TEXT NOT NULL,
  side TEXT NOT NULL,
  limit_price REAL NOT NULL,
  size REAL NOT NULL,
  status TEXT NOT NULL,
  mode TEXT NOT NULL,
  raw_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fills (
  fill_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  intent_id TEXT,
  token_id TEXT NOT NULL,
  side TEXT NOT NULL,
  price REAL NOT NULL,
  size REAL NOT NULL,
  fee REAL NOT NULL,
  raw_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS positions (
  token_id TEXT PRIMARY KEY,
  quantity REAL NOT NULL,
  avg_entry REAL NOT NULL,
  realized_pnl REAL NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pnl_snapshots (
  ts INTEGER PRIMARY KEY,
  realized REAL NOT NULL,
  unrealized REAL NOT NULL,
  equity REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS risk_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  severity TEXT NOT NULL,
  reason TEXT NOT NULL,
  metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_intent ON orders(intent_id);
CREATE INDEX IF NOT EXISTS idx_fills_order ON fills(order_id);
CREATE INDEX IF NOT EXISTS idx_market_tokens_market ON market_tokens(market_id);
