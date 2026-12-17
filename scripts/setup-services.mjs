import { setupStripeSandbox } from './setup-stripe-sandbox.mjs';
import { neon } from '@neondatabase/serverless';
import { mkdir, writeFile } from 'node:fs/promises';

async function setup() {
  // Preview builds may run without the AgentMail key (it is a Production secret); Production still requires it.
  const skipInbox = !process.env.AGENTMAIL_API_KEY_MAC && process.env.VERCEL_ENV === 'preview';
  if (!process.env.DATABASE_URL || (!process.env.AGENTMAIL_API_KEY_MAC && !skipInbox)) {
    throw new Error('Connect Neon and AgentMail before building.');
  }
  const sql = neon(process.env.DATABASE_URL);
  await sql`
    CREATE TABLE IF NOT EXISTS roster_signups (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      request_id UUID NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      competitions TEXT NOT NULL,
      utm_source TEXT NOT NULL DEFAULT 'direct',
      utm_campaign TEXT NOT NULL DEFAULT '',
      page_url TEXT NOT NULL DEFAULT '',
      rules_confirmed BOOLEAN NOT NULL,
      environment TEXT NOT NULL DEFAULT 'production'
    )`;
  await sql`ALTER TABLE roster_signups
    ADD COLUMN IF NOT EXISTS date_of_birth DATE,
    ADD COLUMN IF NOT EXISTS quiz_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS qualified BOOLEAN,
    ADD COLUMN IF NOT EXISTS meets_profile BOOLEAN,
    ADD COLUMN IF NOT EXISTS quiz_reasons TEXT,
    ADD COLUMN IF NOT EXISTS age_at_signup INTEGER,
    ADD COLUMN IF NOT EXISTS welcome_emailed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS checkout_started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS founding_free_month_offered BOOLEAN,
    ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS terms_version TEXT,
    ADD COLUMN IF NOT EXISTS payment_status TEXT,
    ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT,
    ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT,
    ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT,
    ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS terms_ip TEXT,
    ADD COLUMN IF NOT EXISTS terms_evidence JSONB,
    ADD COLUMN IF NOT EXISTS promo_code TEXT,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sms_consent BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS club_captain BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS billing_period TEXT NOT NULL DEFAULT 'monthly',
    ADD COLUMN IF NOT EXISTS sms_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS owner_notified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS subscription_status TEXT,
    ADD COLUMN IF NOT EXISTS captain_active BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS captain_granted BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS captain_invited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS notify_pref TEXT NOT NULL DEFAULT 'realtime',
    ADD COLUMN IF NOT EXISTS conversion_sent_at TIMESTAMPTZ`;
  await sql`CREATE TABLE IF NOT EXISTS captain_accounts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    roster_signup_id BIGINT NOT NULL UNIQUE REFERENCES roster_signups(id),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ)`;
  await sql`ALTER TABLE captain_accounts ADD COLUMN IF NOT EXISTS setup_reminders INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMPTZ`;
  await sql`CREATE TABLE IF NOT EXISTS captain_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES captain_accounts(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ)`;
  await sql`CREATE TABLE IF NOT EXISTS captain_sessions (
    token_hash TEXT PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES captain_accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS captain_login_attempts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ok BOOLEAN NOT NULL)`;
  await sql`CREATE INDEX IF NOT EXISTS captain_login_attempts_email_at ON captain_login_attempts (email, at)`;
  await sql`CREATE TABLE IF NOT EXISTS signup_attempts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ip_hash TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`CREATE INDEX IF NOT EXISTS signup_attempts_ip_at ON signup_attempts (ip_hash, at)`;
  await sql`CREATE TABLE IF NOT EXISTS events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_by_account_id BIGINT NOT NULL REFERENCES captain_accounts(id),
    sport TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    location_name TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    review_token_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    approved_at TIMESTAMPTZ)`;
  await sql`CREATE INDEX IF NOT EXISTS events_status_starts ON events (status, starts_at)`;
  await sql`CREATE INDEX IF NOT EXISTS events_review_token ON events (review_token_hash)`;
  await sql`CREATE TABLE IF NOT EXISTS event_rsvps (
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    roster_signup_id BIGINT NOT NULL REFERENCES roster_signups(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, roster_signup_id))`;
  await sql`ALTER TABLE events ADD COLUMN IF NOT EXISTS capacity INTEGER`;
  await sql`ALTER TABLE events ADD COLUMN IF NOT EXISTS sub_spots INTEGER`;
  await sql`ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'player'`;
  await sql`CREATE TABLE IF NOT EXISTS member_workouts (
    member_id BIGINT NOT NULL REFERENCES roster_signups(id),
    day DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (member_id, day))`;
  await sql`ALTER TABLE events ADD COLUMN IF NOT EXISTS owner_comment TEXT`;
  await sql`ALTER TABLE events ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ`;
  await sql`ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ`;
  await sql`ALTER TABLE roster_signups ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE roster_signups ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ`;
  // Charge reminders: when the free trial ends, what the next payment is, and which reminders already went out.
  await sql`ALTER TABLE roster_signups
    ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS renewal_amount_cents INTEGER,
    ADD COLUMN IF NOT EXISTS trial_reminded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS renewal_reminded_for TIMESTAMPTZ`;
  // Badass Badge, profile photo and public roster.
  await sql`ALTER TABLE roster_signups
    ADD COLUMN IF NOT EXISTS badge_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS public_slug TEXT,
    ADD COLUMN IF NOT EXISTS show_public BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS avatar BYTEA,
    ADD COLUMN IF NOT EXISTS avatar_type TEXT,
    ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS roster_signups_public_slug ON roster_signups (public_slug) WHERE public_slug IS NOT NULL`;
  await sql`CREATE TABLE IF NOT EXISTS owner_tokens (
    token_hash TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ)`;
  await sql`CREATE TABLE IF NOT EXISTS owner_sessions (
    token_hash TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL)`;
  await sql`ALTER TABLE captain_tokens ADD COLUMN IF NOT EXISTS new_email TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS membership_cancellations (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES roster_signups(id),
    source TEXT NOT NULL,
    reason TEXT,
    comment TEXT,
    access_ends TIMESTAMPTZ,
    owner_notified_at TIMESTAMPTZ,
    member_notified_at TIMESTAMPTZ,
    resumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE membership_cancellations ADD COLUMN IF NOT EXISTS member_notified_at TIMESTAMPTZ`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS membership_cancellations_open ON membership_cancellations (member_id) WHERE resumed_at IS NULL`;
  await sql`CREATE TABLE IF NOT EXISTS event_notifications (
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    roster_signup_id BIGINT NOT NULL REFERENCES roster_signups(id),
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, roster_signup_id))`;
  await sql`CREATE TABLE IF NOT EXISTS event_ratings (
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES roster_signups(id) ON DELETE CASCADE,
    stars SMALLINT CHECK (stars BETWEEN 1 AND 5),
    again BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, member_id))`;
  await sql`CREATE TABLE IF NOT EXISTS event_host_reminders (
    event_id BIGINT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS lead_emails (
    id BIGSERIAL PRIMARY KEY,
    roster_signup_id BIGINT NOT NULL REFERENCES roster_signups(id) ON DELETE CASCADE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT)`;
  await sql`CREATE INDEX IF NOT EXISTS lead_emails_signup_idx ON lead_emails (roster_signup_id, sent_at DESC)`;
  // Lead email series: which step an email was, the owner's on/off switch, and a per-lead unsubscribe.
  await sql`ALTER TABLE lead_emails ADD COLUMN IF NOT EXISTS series_step SMALLINT`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS lead_emails_series_unique ON lead_emails (roster_signup_id, series_step) WHERE series_step IS NOT NULL AND status IN ('sent', 'pending')`;
  await sql`ALTER TABLE roster_signups ADD COLUMN IF NOT EXISTS series_unsubscribed_at TIMESTAMPTZ`;
  await sql`CREATE TABLE IF NOT EXISTS lead_series_settings (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    enabled BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE lead_series_settings ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ`;
  await sql`ALTER TABLE roster_signups ADD COLUMN IF NOT EXISTS referred_by_code TEXT`;
  // How the member wants the schedule of upcoming pickup games: email, text or both.
  await sql`ALTER TABLE roster_signups ADD COLUMN IF NOT EXISTS schedule_delivery TEXT NOT NULL DEFAULT 'email'`;
  await sql`CREATE TABLE IF NOT EXISTS referral_codes (
    id SERIAL PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES roster_signups(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    stripe_promotion_code_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE referral_codes ADD COLUMN IF NOT EXISTS stripe_fallback_promotion_id TEXT`;
  await sql`ALTER TABLE referral_codes ADD COLUMN IF NOT EXISTS status_emailed_at TIMESTAMPTZ`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_member_unique ON referral_codes (member_id)`;
  await sql`CREATE TABLE IF NOT EXISTS referral_redemptions (
    id SERIAL PRIMARY KEY,
    code_id INTEGER NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
    signup_id INTEGER NOT NULL UNIQUE REFERENCES roster_signups(id) ON DELETE CASCADE,
    session_id TEXT,
    redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS referral_rewards (
    id SERIAL PRIMARY KEY,
    member_id INTEGER NOT NULL UNIQUE REFERENCES roster_signups(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    credited_at TIMESTAMPTZ,
    stripe_txn_id TEXT,
    error TEXT)`;
  await sql`CREATE TABLE IF NOT EXISTS email_templates (
    key TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS waitlist_signups (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    zip TEXT NOT NULL,
    interest TEXT NOT NULL,
    note TEXT,
    utm_source TEXT,
    environment TEXT)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS waitlist_signups_unique ON waitlist_signups (email, interest, zip)`;
  // Cookie-banner counts: one counter per hour x event x page x device x source group. No per-visitor rows, no IDs.
  await sql`CREATE TABLE IF NOT EXISTS consent_counts (
    hour TIMESTAMPTZ NOT NULL,
    event TEXT NOT NULL,
    path TEXT NOT NULL,
    device TEXT NOT NULL,
    source TEXT NOT NULL,
    environment TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (hour, event, path, device, source, environment))`;
  // Game group chat: one board per game. Soft delete keeps an audit trail; reads and prefs are per member per game.
  await sql`CREATE TABLE IF NOT EXISTS game_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES roster_signups(id),
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
    reply_to_id BIGINT REFERENCES game_messages(id) ON DELETE SET NULL,
    pinned BOOLEAN NOT NULL DEFAULT false,
    kind TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ)`;
  await sql`CREATE INDEX IF NOT EXISTS game_messages_event_created ON game_messages (event_id, created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS game_messages_author_created ON game_messages (author_id, created_at)`;
  await sql`CREATE TABLE IF NOT EXISTS game_chat_reads (
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES roster_signups(id) ON DELETE CASCADE,
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, member_id))`;
  await sql`CREATE TABLE IF NOT EXISTS game_chat_prefs (
    event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES roster_signups(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'all' CHECK (mode IN ('all', 'mentions', 'mute')),
    emailed_at TIMESTAMPTZ,
    UNIQUE (event_id, member_id))`;
  console.log('Neon roster_signups table ready.');
  await setupStripeSandbox();

  if (skipInbox) {
    await mkdir('assets', { recursive: true });
    await writeFile('assets/contact.json', JSON.stringify({ email: 'pickupgames@agentmail.to' }) + '\n');
    console.log('Preview build: AgentMail key not set, skipped inbox check.');
    return;
  }
  const headers = { Authorization: `Bearer ${process.env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' };
  const inboxAddress = 'pickupgames@agentmail.to';
  async function findInbox() {
    // The inbox already exists in the owner's AgentMail account; look it up by its address.
    const response = await fetch(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inboxAddress)}`, { headers, signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`AgentMail lookup failed (${response.status}).`);
    return response.json();
  }
  let inbox = await findInbox();
  if (!inbox) {
    const response = await fetch('https://api.agentmail.to/v0/inboxes', {
      method: 'POST', headers, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ username: 'pickupgames', display_name: 'Mansfield Athletic Club' }),
    });
    if (response.ok) inbox = await response.json();
    else {
      // A concurrent deployment may have provisioned the same inbox.
      inbox = await findInbox();
      if (!inbox) throw new Error(`AgentMail inbox creation failed (${response.status}).`);
    }
  }
  const email = inbox.email || inbox.inbox_id;
  if (typeof email !== 'string' || !email.includes('@')) throw new Error('AgentMail did not return an email address.');
  await mkdir('assets', { recursive: true });
  await writeFile('assets/contact.json', JSON.stringify({ email }) + '\n');
  console.log(`Project inbox ready: ${email}. Welcome emails send from this inbox; members reply here with screenshots.`);
}

setup().catch(error => {
  // Never print provider errors that could contain connection strings or keys.
  const safe = /^(Connect |AgentMail |Project inbox|Stripe sandbox)/.test(error.message) ? error.message : 'Service initialization failed; check provider connection and permissions.';
  console.error(safe);
  process.exitCode = 1;
});
