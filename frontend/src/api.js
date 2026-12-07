export async function api(path) {
  let response;
  try {
    response = await fetch(`/api/${path}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") throw new Error("Server response timed out. Please check Flask and Ganache.");
    throw new Error("Could not connect to the server. Please make sure Flask is running.");
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("Server is not ready. Please check that Flask is running and try again."); }
  if (!response.ok) throw new Error(data.error?.message || "Failed to load election data.");
  return data;
}
