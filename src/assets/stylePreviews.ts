export const stylePreviews = import.meta.glob<string>("./style-*.webp", {
  eager: true,
  import: "default",
});
