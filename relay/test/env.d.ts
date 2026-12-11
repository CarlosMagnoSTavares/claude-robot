declare module 'cloudflare:test' {
  interface ProvidedEnv {
    HUB: DurableObjectNamespace;
    DEVICE_TOKEN: string;
    USER_TOKEN: string;
  }
}
