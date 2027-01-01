import { starter } from "../catalog.mjs";
export async function seed(d) {
  await d("catalog").insert(starter).onConflict("code").ignore();
}
