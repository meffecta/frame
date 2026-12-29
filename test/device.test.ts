import { describe, expect, it } from "vitest";
import { decodeBmp4, encodeBmp4 } from "../src/device/bmp";
import { nearest, quantize } from "../src/device/quantize";
import { sleepSecondsUntilNextWake } from "../src/device/schedule";
import { type FrameSettings, parseFrameSettings, type RawFrameSettings } from "../src/device/settings";
import { Code } from "../src/device/spec";
import { frameOf, parseTelemetry } from "../src/device/telemetry";

describe("encodeBmp4", () => {
  const codes = new Uint8Array(1200 * 1600).fill(Code.white);
  codes[0] = Code.black;
  codes[1] = Code.red;
  codes[1200 * 1600 - 1] = Code.yellow;
  const bmp = encodeBmp4(codes, 1200, 1600);
  const v = new DataView(bmp.buffer);

  it("writes the header the firmware's pass-through path requires", () => {
    // firmware: bpp == 4 && topDown && width == IMG_WIDTH && height == IMG_HEIGHT → copied as-is
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe("BM");
    expect(v.getUint16(28, true)).toBe(4);
    expect(v.getUint32(30, true)).toBe(0);
    expect(v.getInt32(18, true)).toBe(1200);
    expect(v.getInt32(22, true)).toBe(-1600);
    expect(v.getUint32(10, true)).toBe(118);
    expect(bmp.length).toBe(118 + (1200 * 1600) / 2);
    expect(v.getUint32(2, true)).toBe(bmp.length);
  });

  it("packs the left pixel into the high nibble, rows top-down", () => {
    expect(bmp[118]).toBe((Code.black << 4) | Code.red);
    expect(bmp[bmp.length - 1]).toBe((Code.white << 4) | Code.yellow);
  });

  it("round-trips through decodeBmp4", () => {
    expect(decodeBmp4(bmp).codes).toEqual(codes);
  });
});

it("writes the small panel's image lying down, as its firmware takes it", () => {
  const bmp = encodeBmp4(new Uint8Array(800 * 480).fill(Code.white), 800, 480);
  const v = new DataView(bmp.buffer);
  expect([v.getInt32(18, true), v.getInt32(22, true), bmp.length]).toEqual([800, -480, 118 + (800 * 480) / 2]);
});

describe("quantize", () => {
  it("maps palette colours to their panel codes", () => {
    expect(nearest(0, 0, 0)).toBe(Code.black);
    expect(nearest(255, 255, 255)).toBe(Code.white);
    expect(nearest(255, 0, 0)).toBe(Code.red);
    expect(nearest(0, 0, 255)).toBe(Code.blue);
    expect(nearest(0, 255, 0)).toBe(Code.green);
    expect(nearest(255, 255, 0)).toBe(Code.yellow);
  });

  it("snaps anti-aliased greys to black or white, never to a colour", () => {
    for (let g = 0; g <= 255; g += 5) expect([Code.black, Code.white]).toContain(nearest(g, g, g));
    expect(nearest(100, 100, 100)).toBe(Code.black);
    expect(nearest(200, 200, 200)).toBe(Code.white);
  });

  it("keeps edges of coloured shapes on white within that colour or white", () => {
    expect([Code.red, Code.white]).toContain(nearest(255, 128, 128));
    expect([Code.blue, Code.white]).toContain(nearest(128, 128, 255));
  });

  it("treats transparent pixels as white", () => {
    expect(quantize(new Uint8Array([0, 0, 0, 0]))[0]).toBe(Code.white);
  });
});

describe("sleepSecondsUntilNextWake", () => {
  const tz = "Europe/Stockholm";
  const times = ["06:00", "12:00", "17:00"];

  it("sleeps until the next slot today", () => {
    // 09:00 local (CET, UTC+1) → 12:00 local
    expect(sleepSecondsUntilNextWake(new Date("2026-12-09T08:00:00Z"), times, tz)).toBe(3 * 3600);
  });

  it("wraps to the first slot tomorrow", () => {
    // 18:00 local → 06:00 next day
    expect(sleepSecondsUntilNextWake(new Date("2026-12-09T17:00:00Z"), times, tz)).toBe(12 * 3600);
  });

  it("skips a slot that is closer than the drift tolerance", () => {
    // woke at 11:55 local, slightly early for 12:00 → next is 17:00
    expect(sleepSecondsUntilNextWake(new Date("2026-12-09T10:55:00Z"), times, tz)).toBe(5 * 3600 + 5 * 60);
  });

  it("follows wall-clock time across a DST change", () => {
    // 2027-03-28 clocks go 02:00 → 03:00. 17:00 CET Saturday → 06:00 CEST Sunday is 12 h.
    expect(sleepSecondsUntilNextWake(new Date("2027-03-27T16:00:00Z"), times, tz)).toBe(12 * 3600);
  });

  it("clamps to the firmware's accepted range", () => {
    expect(sleepSecondsUntilNextWake(new Date("2026-12-09T08:00:00Z"), [], tz)).toBe(86_400);
    expect(sleepSecondsUntilNextWake(new Date("2026-12-09T08:00:00Z"), ["09:30"], tz, 0)).toBeGreaterThanOrEqual(60);
  });
});

describe("parseTelemetry", () => {
  it("reads the X-OpenPaper-* headers", () => {
    const h = new Headers({
      "X-OpenPaper-Battery-Millivolts": "5120",
      "X-OpenPaper-USB-Connected": "0",
      "X-OpenPaper-Wakeup": "timer",
      "X-OpenPaper-WiFi-RSSI": "-61",
    });
    expect(parseTelemetry(h, new Date(0))).toMatchObject({ batteryMv: 5120, usb: false, wakeup: "timer", rssi: -61 });
  });

  it("tells which frame it is", () => {
    const from = (display?: string) =>
      frameOf(
        parseTelemetry(new Headers({ "X-OpenPaper-Wakeup": "timer", ...(display ? { "X-OpenPaper-Display": display } : {}) }), new Date(0)),
      );
    expect([from("epd13"), from("epd7"), from()]).toEqual(["L", "7", "L"]);
  });

  it("returns undefined for requests without device headers", () => {
    expect(parseTelemetry(new Headers(), new Date(0))).toBeUndefined();
  });
});

describe("parseFrameSettings", () => {
  const parse = (raw: RawFrameSettings): { settings: FrameSettings; problems: string[] } => {
    const problems: string[] = [];
    return { settings: parseFrameSettings(raw, problems), problems };
  };

  it("changes nothing on the frame unless something is set", () => {
    expect(parse({})).toEqual({ settings: {}, problems: [] });
    expect(parse({ FRAME_NEW_URL: " ", FRAME_NEW_PASSWORD: "", MOTION_WAKEUP: "", AUTO_ROTATION: "" })).toEqual({
      settings: {},
      problems: [],
    });
  });

  it("uses the firmware's names and types", () => {
    const { settings, problems } = parse({
      FRAME_NEW_URL: "https://new.example/frame.bmp",
      FRAME_NEW_PASSWORD: "n3w-and-long",
      MOTION_WAKEUP: "true",
      AUTO_ROTATION: "False",
    });
    expect(settings).toEqual({
      downloadUrl: "https://new.example/frame.bmp",
      httpAuthPassword: "n3w-and-long",
      motionWakeup: true,
      autoRotation: false,
    });
    expect(problems).toEqual([]);
  });

  it("never hands out an address that would strand the frame", () => {
    for (const url of ["new.example/frame.bmp", "https://", "https://new.example", `https://new.example/${"x".repeat(128)}/frame.bmp`]) {
      const { settings, problems } = parse({ FRAME_NEW_URL: url });
      expect(settings).toEqual({});
      expect(problems).toHaveLength(1);
    }
  });

  it("never hands out a password that the board would refuse", () => {
    const { settings, problems } = parse({ FRAME_NEW_PASSWORD: "elevenchars" });
    expect(settings).toEqual({});
    expect(problems).toHaveLength(1);
  });

  it("says what is wrong without repeating the value: problems are drawn on the image", () => {
    const { settings, problems } = parse({ FRAME_NEW_URL: "secret-host", FRAME_NEW_PASSWORD: "p".repeat(129), MOTION_WAKEUP: "yes" });
    expect(settings).toEqual({});
    expect(problems).toHaveLength(3);
    expect(problems.join()).not.toMatch(/secret-host|ppp/);
  });
});
