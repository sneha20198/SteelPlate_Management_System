import { useEffect, useRef, useState } from "react";
import { api } from "../config/api";
import { fetchDashboard, viewDashboard } from "../utils/dashboardState";

export function useDashboardData(token) {
  const [result, setResult] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const activeToken = useRef(token);
  activeToken.current = token;

  async function refresh() {
    if (!token) return;

    setRefreshing(true);

    try {
      const next = await fetchDashboard(token, api.getDashboard);

      // Ignore a late response after logout or a change of user
      if (activeToken.current !== token) return;

      setResult(next);
    } catch (error) {
      console.error("Dashboard loading failed:", error);

      if (activeToken.current === token) {
        setResult(null);
      }
    } finally {
      if (activeToken.current === token) {
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    setResult(null);
    setRefreshing(false);
    void refresh();
  }, [token]);

  return { ...viewDashboard(token, result, refreshing), refresh };
}
