import { randomUUID } from "node:crypto";
import { requireLoopbackEmulator } from "./emulatorSession.mjs";
// The receipt bytes live in Storage Emulator, never in this application's memory.
export const emulatorReceiptBucket = (nativeBucket) => {
  requireLoopbackEmulator(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
  const links = new Map();
  return {
    file(path) {
      const file = nativeBucket.file(path);
      return {
        save: (bytes, options) => file.save(bytes, options),
        async getSignedUrl({ expires }) {
          await file.getMetadata();
          const token = randomUUID();
          links.set(token, {
            path,
            expires: Math.min(Number(expires), Date.now() + 60000),
          });
          return [`/__lunch/receipt/${token}`];
        },
      };
    },
    async readLink(token) {
      const link = links.get(token);
      if (!link || link.expires <= Date.now()) return null;
      const file = nativeBucket.file(link.path);
      try {
        const [[bytes], [metadata]] = await Promise.all([
          file.download(),
          file.getMetadata(),
        ]);
        return { bytes, type: metadata.contentType };
      } catch {
        return null;
      }
    },
  };
};
