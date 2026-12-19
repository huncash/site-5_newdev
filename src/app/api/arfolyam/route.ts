export async function GET(): Promise<Response> {
  return Response.json({ error: "paused" }, { status: 503 });
}
