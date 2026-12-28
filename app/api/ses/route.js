import { database } from "../../../db.mjs";
import { receive } from "../../../ses.mjs";

export async function POST(request) {
  if (process.env.BRICK_DEMO === "1" || !process.env.SES_TOPIC_ARNS)
    return new Response(null, { status: 404 });
  try {
    const status = await receive(request, database);
    return new Response(null, { status });
  } catch {
    console.error("SES feedback processing failed");
    return new Response(null, { status: 503 });
  }
}
