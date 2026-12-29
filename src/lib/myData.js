import { supabase } from "./supabase.js";

// "Download my data": asks the database for a copy of the signed-in person's own data
// (the database works out who that is from the login) and saves it as a file on their device.
export async function downloadMyData() {
  const { data, error } = await supabase.rpc("export_my_data");
  if (error) {
    if (String(error.message || "").includes("too many")) {
      return { error: "You can download your data 3 times a day. Please try again tomorrow." };
    }
    return { error: "Couldn't prepare your data. Please try again." };
  }
  if (!data) return { error: "Couldn't prepare your data. Please try again." };

  try {
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `campusly-my-data-${day}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch {
    return { error: "Couldn't save the file. Please try again." };
  }
  return {};
}