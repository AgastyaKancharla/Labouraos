import { SESSIONLESS_TEST_TOKENS_ENV } from '../common/auth/sessionless-tokens';

// Test-only: many specs sign an access token directly instead of logging in, so it
// has no session id. Outside Jest such a token is always refused (jwt.strategy.ts).
process.env[SESSIONLESS_TEST_TOKENS_ENV] = '1';

// Links go as a chat message in production (switch link_chat_only); tests keep the template path unless a spec turns it on.
process.env.RUNTIME_SWITCH_LINK_CHAT_ONLY = 'off';
