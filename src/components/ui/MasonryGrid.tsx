import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeColumnCount, distributeMasonryColumns } from "@/lib/masonry";
import { cn } from "@/lib/utils";

export interface MasonryGridProps<T> {
  items: T[];
  getKey: (item: T, index: number) => React.Key;
  renderItem: (item: T, index: number) => React.ReactNode;
  minColumnWidth?: number;
  fixedColumnWidth?: number;
  maxColumns?: number;
  minColumns?: number;
  gap?: number;
  strategy?: "shortest" | "row-order";
  getItemWeight?: (item: T, index: number) => number;
  className?: string;
}

export function MasonryGrid<T>({
  items,
  getKey,
  renderItem,
  minColumnWidth = 220,
  fixedColumnWidth,
  maxColumns = 5,
  minColumns = 1,
  gap = 12,
  strategy = "shortest",
  getItemWeight,
  className,
}: MasonryGridProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState<number>(() => Math.max(1, minColumns));
  const basisWidth = fixedColumnWidth ?? minColumnWidth;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = (width: number) => {
      const next = computeColumnCount(width, basisWidth, gap, maxColumns, minColumns);
      setColumnCount((prev) => (prev === next ? prev : next));
    };

    measure(el.clientWidth);

    const onWindowResize = () => {
      measure(el.clientWidth);
    };
    window.addEventListener("resize", onWindowResize);

    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", onWindowResize);
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        measure(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => {
      window.removeEventListener("resize", onWindowResize);
      observer.disconnect();
    };
  }, [basisWidth, gap, maxColumns, minColumns]);

  const columns = useMemo(
    () =>
      distributeMasonryColumns(items, columnCount, {
        strategy,
        getWeight: getItemWeight,
      }),
    [items, columnCount, strategy, getItemWeight],
  );

  return (
    <div
      ref={containerRef}
      style={{ gap: `${gap}px` }}
      className={cn("flex w-full items-start", className)}
    >
      {columns.map((col, colIndex) => (
        <div
          key={colIndex}
          style={
            fixedColumnWidth
              ? { width: `${fixedColumnWidth}px`, maxWidth: "100%", gap: `${gap}px` }
              : { gap: `${gap}px` }
          }
          className={cn(
            "flex flex-col",
            fixedColumnWidth ? "shrink-0" : "min-w-0 flex-1",
          )}
        >
          {col.map(({ item, index }) => (
            <React.Fragment key={getKey(item, index)}>
              {renderItem(item, index)}
            </React.Fragment>
          ))}
        </div>
      ))}
    </div>
  );
}
