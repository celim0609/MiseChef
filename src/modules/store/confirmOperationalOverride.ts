// The server returns warnings only after authorization and before any write.
// Retrying still revalidates permissions, the current order and Store policy.
export async function withOperationalOverride<T>(operation: (override?: { confirmed: true; reason: string }) => Promise<T>): Promise<T> {
  try { return await operation(); } catch (error) {
    const details = (error as { details?: { kind?: string; warnings?: string[] } }).details;
    if (details?.kind !== 'operational-override') throw error;
    if (!window.confirm(`Operational override\n\n${(details.warnings || []).join('\n')}\n\nConfirm the agreed arrangement? Paid pricing will not be changed by rescheduling.`)) throw error;
    const reason = window.prompt('Reason for this operational override (required, maximum 500 characters):');
    if (!reason?.trim() || reason.trim().length > 500) throw error;
    return operation({ confirmed: true, reason: reason.trim() });
  }
}
