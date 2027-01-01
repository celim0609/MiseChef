// OTP exchange and ID-token verification use only Firebase Auth Emulator.
export const requireLoopbackEmulator = (host) => {
  if (!/^127\.0\.0\.1:\d+$/.test(host || ""))
    throw new Error("An isolated loopback emulator is required.");
  return `http://${host}`;
};
export const phoneEmulatorSession = async ({ auth, projectId, phone }) => {
  if (!projectId.startsWith("demo-misechef-"))
    throw new Error("Synthetic project required.");
  const origin = requireLoopbackEmulator(
    process.env.FIREBASE_AUTH_EMULATOR_HOST,
  );
  const post = async (path, data) => {
    const response = await fetch(
      `${origin}/identitytoolkit.googleapis.com/v1/${path}?key=synthetic-emulator-key`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    );
    const body = await response.json();
    if (!response.ok) throw new Error("Emulator phone authentication failed.");
    return body;
  };
  const sent = await post("accounts:sendVerificationCode", {
    phoneNumber: phone,
  });
  const response = await fetch(
    `${origin}/emulator/v1/projects/${projectId}/verificationCodes`,
  );
  const { verificationCodes = [] } = await response.json();
  const challenge = verificationCodes.find(
    (value) =>
      value.sessionInfo === sent.sessionInfo && value.phoneNumber === phone,
  );
  if (!challenge)
    throw new Error("The synthetic OTP challenge is unavailable.");
  const session = await post("accounts:signInWithPhoneNumber", {
    sessionInfo: sent.sessionInfo,
    code: challenge.code,
  });
  const decoded = await auth.verifyIdToken(session.idToken, true);
  if (decoded.phone_number !== phone)
    throw new Error("The verified phone claim does not match.");
  return {
    idToken: session.idToken,
    decoded,
    expiresAt: Date.now() + Number(session.expiresIn) * 1000,
  };
};
