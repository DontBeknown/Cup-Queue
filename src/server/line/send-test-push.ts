import "server-only";

const TEST_MESSAGE = "ทดสอบการแจ้งเตือน CupQueue สำหรับคิวรับเครื่องดื่ม";

export async function sendTestPush(
  lineUserId: string,
  accessToken: string,
  retryKey: string,
): Promise<boolean> {
  try {
    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Line-Retry-Key": retryKey,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text: TEST_MESSAGE }],
      }),
      signal: AbortSignal.timeout(5_000),
    });
    return (
      response.status === 200 ||
      (response.status === 409 &&
        response.headers.has("x-line-accepted-request-id"))
    );
  } catch {
    return false;
  }
}
