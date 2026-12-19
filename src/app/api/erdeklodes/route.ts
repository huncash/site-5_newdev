export async function POST(): Promise<Response> {
  return Response.json({ error: "paused" }, { status: 503 });
}
