/**
 * The settings file the offline firmware reads on every wake, before the image
 * (docs/device.md). The keys are the firmware's own. It leaves alone what the
 * file does not mention. What goes in it is worked out by settingsFor (src/frames.ts).
 */
export interface FrameSettings {
  downloadUrl?: string;
  httpAuthPassword?: string;
  motionWakeup?: boolean;
  autoRotation?: boolean;
}
