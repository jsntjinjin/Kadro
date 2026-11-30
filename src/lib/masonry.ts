export function computeColumnCount(
  containerWidth: number,
  minColumnWidth: number,
  gap: number,
  maxColumns: number,
  minColumns = 1,
): number {
  if (containerWidth <= 0 || minColumnWidth <= 0) {
    return Math.max(1, minColumns);
  }
  const raw = Math.floor((containerWidth + gap) / (minColumnWidth + gap));
  return Math.max(minColumns, Math.min(maxColumns, raw));
}

export function dimensionsToWeight(
  width?: number | null,
  height?: number | null,
  fallback = 1,
): number {
  if (
    typeof width === "number" &&
    typeof height === "number" &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  ) {
    return Math.min(2.0, Math.max(0.45, height / width));
  }
  return fallback;
}

export function aspectRatioToWeight(
  aspectRatio?: string | null,
  fallback = 1,
): number {
  const raw = (aspectRatio ?? "").trim();
  if (!raw || raw === "auto") return fallback;
  const parts = raw.split(":");
  if (parts.length !== 2) return fallback;
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  return dimensionsToWeight(w, h, fallback);
}

export interface MasonryEntry<T> {
  item: T;
  index: number;
}

export function distributeMasonryColumns<T>(
  items: T[],
  columnCount: number,
  options?: {
    strategy?: "shortest" | "row-order";
    getWeight?: (item: T, index: number) => number;
  },
): Array<Array<MasonryEntry<T>>> {
  const cols = Math.max(1, Math.floor(columnCount));
  const columns: Array<Array<MasonryEntry<T>>> = Array.from({ length: cols }, () => []);
  if (items.length === 0) return columns;

  const strategy = options?.strategy ?? "shortest";
  if (strategy === "row-order") {
    items.forEach((item, index) => {
      columns[index % cols].push({ item, index });
    });
    return columns;
  }

  const heights = Array.from({ length: cols }, () => 0);
  const getWeight = options?.getWeight;
  items.forEach((item, index) => {
    let shortestCol = 0;
    for (let c = 1; c < cols; c++) {
      if (heights[c] < heights[shortestCol]) {
        shortestCol = c;
      }
    }
    const weight = getWeight ? Math.max(0.1, getWeight(item, index)) : 1;
    columns[shortestCol].push({ item, index });
    heights[shortestCol] += weight;
  });

  return columns;
}
