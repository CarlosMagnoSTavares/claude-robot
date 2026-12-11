export interface Env {
  HUB: DurableObjectNamespace<import('./hub').RobotHub>;
  DEVICE_TOKEN: string;
  USER_TOKEN: string;
}
