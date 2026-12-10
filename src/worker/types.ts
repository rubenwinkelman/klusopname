export interface WorkerEnv extends Env {
  ADMIN_PIN?: string;
  SESSION_SECRET?: string;
  AI_GATEWAY_COMPAT_URL?: string;
  AI_GATEWAY_TOKEN?: string;
  AI_PROVIDER_API_KEY?: string;
}
