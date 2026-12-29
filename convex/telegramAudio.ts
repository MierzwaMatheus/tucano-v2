export async function transcribeAudio(
  audio: ArrayBuffer,
  format: string,
): Promise<string> {
  const formData = new FormData();
  formData.append("model", "gpt-4o-mini-transcribe");
  formData.append(
    "file",
    new Blob([audio], { type: `audio/${format}` }),
    `audio.${format}`,
  );
  formData.append("response_format", "json");
  formData.append("language", "pt");

  const response = await fetch(
    "https://api.openai.com/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: formData,
    },
  );
  if (!response.ok)
    throw new Error(`Transcription failed: ${response.status}`);

  const data = (await response.json()) as { text?: string };
  if (!data.text) throw new Error("Empty transcription");
  return data.text;
}

const FORMATS: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/mp3": "mp3",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/mp4": "m4a",
};

export function getAudioFormatFromMimeType(mimeType: string): string {
  return FORMATS[mimeType.toLowerCase()] ?? "ogg";
}
