export async function api(path) {
  let response;
  try {
    response = await fetch(`/api/${path}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") throw new Error("Máy chủ phản hồi quá chậm. Hãy kiểm tra Flask và Ganache.");
    throw new Error("Không kết nối được máy chủ. Hãy kiểm tra Flask đang chạy.");
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("Máy chủ chưa sẵn sàng. Hãy kiểm tra Flask đang chạy và thử lại."); }
  if (!response.ok) throw new Error(data.error?.message || "Không tải được dữ liệu bầu cử.");
  return data;
}
