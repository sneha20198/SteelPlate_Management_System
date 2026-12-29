// Dashboard data is private: it is fetched only with a session token and is
// shown only while that same token is still active.

export async function fetchDashboard(token, getDashboard) {
  if (!token) return null;

  try {
    const data = await getDashboard();
    return { token, data: data ?? null, error: "" };
  } catch (error) {
    return { token, data: null, error: error.message };
  }
}

export function viewDashboard(token, result, refreshing = false) {
  const current = token && result?.token === token ? result : null;

  return {
    dashboard: current?.data ?? null,
    error: current?.error ?? "",
    loading: Boolean(token) && (refreshing || !current)
  };
}
