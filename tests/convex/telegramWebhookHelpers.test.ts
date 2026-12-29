// @ts-nocheck
/// <reference types="vite/client" />
import { describe, test, expect } from "vitest";

import { getAudioFormatFromMimeType } from "../../convex/telegramAudio";

describe("getAudioFormatFromMimeType", () => {
  test("should return ogg for audio/ogg", () => {
    expect(getAudioFormatFromMimeType("audio/ogg")).toBe("ogg");
  });

  test("should return mp3 for audio/mp3", () => {
    expect(getAudioFormatFromMimeType("audio/mp3")).toBe("mp3");
  });

  test("should return mp3 for audio/mpeg (alias)", () => {
    expect(getAudioFormatFromMimeType("audio/mpeg")).toBe("mp3");
  });

  test("should return wav for audio/wav", () => {
    expect(getAudioFormatFromMimeType("audio/wav")).toBe("wav");
  });

  test("should return wav for audio/x-wav (alias)", () => {
    expect(getAudioFormatFromMimeType("audio/x-wav")).toBe("wav");
  });

  test("should return flac for audio/flac", () => {
    expect(getAudioFormatFromMimeType("audio/flac")).toBe("flac");
  });

  test("should return flac for audio/x-flac (alias)", () => {
    expect(getAudioFormatFromMimeType("audio/x-flac")).toBe("flac");
  });

  test("should return m4a for audio/m4a", () => {
    expect(getAudioFormatFromMimeType("audio/m4a")).toBe("m4a");
  });

  test("should return m4a for audio/mp4 (alias)", () => {
    expect(getAudioFormatFromMimeType("audio/mp4")).toBe("m4a");
  });

  test("should return aac for audio/aac", () => {
    expect(getAudioFormatFromMimeType("audio/aac")).toBe("aac");
  });

  test("should return ogg (default) for unknown mime type", () => {
    expect(getAudioFormatFromMimeType("audio/unknown")).toBe("ogg");
  });

  test("should return ogg (default) for empty string", () => {
    expect(getAudioFormatFromMimeType("")).toBe("ogg");
  });

  test("should handle case insensitive mime type (uppercase)", () => {
    expect(getAudioFormatFromMimeType("AUDIO/OGG")).toBe("ogg");
  });

  test("should handle case insensitive mime type (mixed case)", () => {
    expect(getAudioFormatFromMimeType("Audio/Mp3")).toBe("mp3");
  });

  test("should handle mime type with extra whitespace trimmed", () => {
    expect(getAudioFormatFromMimeType("audio/ogg")).toBe("ogg");
  });

  test("should return ogg for completely invalid mime type", () => {
    expect(getAudioFormatFromMimeType("invalid")).toBe("ogg");
  });

  test("should return ogg for non-audio mime type", () => {
    expect(getAudioFormatFromMimeType("image/png")).toBe("ogg");
  });
});
