import type { ResolvedLocale } from "@/types";
import { getLocale } from "./index";

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") {
    return err;
  }
  if (err instanceof Error) {
    return err.message || String(err);
  }
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
    if (typeof record.error === "string" && record.error.trim()) {
      return record.error;
    }
    try {
      const json = JSON.stringify(err);
      if (json && json !== "{}") return json;
    } catch {
      // Fallback below
    }
  }
  return String(err ?? "");
}

const APP_ERROR_PREFIXES: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^数据库错误:\s*(.*)$/s, (m) => `Database error: ${translateBackendDetail(m[1])}`],
  [/^文件读写错误:\s*(.*)$/s, (m) => `File I/O error: ${translateBackendDetail(m[1])}`],
  [/^网络请求错误:\s*(.*)$/s, (m) => `Network request error: ${translateBackendDetail(m[1])}`],
  [/^JSON 解析错误:\s*(.*)$/s, (m) => `JSON parse error: ${translateBackendDetail(m[1])}`],
  [/^图像处理错误:\s*(.*)$/s, (m) => `Image processing error: ${translateBackendDetail(m[1])}`],
  [/^服务商接口错误 \((\d+)\):\s*(.*)$/s, (m) => `Provider API error (${m[1]}): ${translateBackendDetail(m[2])}`],
  [/^协议解析错误:\s*(.*)$/s, (m) => `Protocol error: ${translateBackendDetail(m[1])}`],
  [/^未找到目标资源:\s*(.*)$/s, (m) => `Not found: ${translateBackendDetail(m[1])}`],
  [/^参数校验失败:\s*(.*)$/s, (m) => `Validation failed: ${translateBackendDetail(m[1])}`],
  [/^路径访问被拒绝:\s*(.*)$/s, (m) => `Path access denied: ${translateBackendDetail(m[1])}`],
  [/^任务已取消$/s, () => "Task cancelled"],
  [/^密钥存储错误:\s*(.*)$/s, (m) => `Secret store error: ${translateBackendDetail(m[1])}`],
];

const EXACT_DETAIL_TRANSLATIONS: Record<string, string> = {
  "应用退出时任务已中断": "Task interrupted when the application exited",
  "任务已取消": "Task cancelled",
  "已取消": "Cancelled",
  "目录不存在": "Directory does not exist",
  "目标路径不是文件夹": "Target path is not a folder",
  "目标目录与当前存储目录相同": "Target directory is the same as the current storage directory",
  "目标目录不能与当前存储目录存在嵌套包含关系":
    "Target directory cannot be nested inside or contain the current storage directory",
  "当前仍有运行中的生图或套图批处理任务，请等待完成或取消后再切换存储目录":
    "Active image or series batch jobs are still running. Wait for them to finish or cancel them before switching the storage directory",
  "目标存储目录不能为空": "Target storage directory cannot be empty",
  "当前数据目录不存在": "Current data directory does not exist",
  "提示词不能为空": "Prompt cannot be empty",
  "图片数据为空": "Image data is empty",
  "图片内容为空": "Image content is empty",
  "参考图大小不能超过 25MB": "Reference image cannot exceed 25 MB",
  "渠道名称和 Base URL 不能为空": "Provider name and Base URL cannot be empty",
  "模型 ID 不能为空": "Model ID cannot be empty",
  "模板名称和提示词指令不能为空": "Template name and system prompt cannot be empty",
  "模板保存后读取失败": "Failed to read template after saving",
  "积木类型必须是 style、color 或 layout": "Block type must be style, color, or layout",
  "积木名称与视觉描述不能为空": "Block name and visual prompt cannot be empty",
  "视觉积木保存后读取失败": "Failed to read visual block after saving",
  "未找到可用的生图模型，请先在「设置」中配置生图模型":
    "No image generation model configured. Please configure one in Settings first",
  "无效 Data URI": "Invalid Data URI",
  "Data URI 缺少逗号分隔符": "Data URI is missing comma separator",
  "Images API 响应缺少 data 数组": "Images API response is missing data array",
  "Images API 返回空图片列表": "Images API returned an empty image list",
  "Chat 响应中未找到图片 URL 或 Base64 数据":
    "No image URL or Base64 data found in Chat response",
  "模型返回内容为空，请重试或更换文本模型":
    "Model returned empty content. Please retry or try another text model",
  "Vision 模型未返回有效文本内容": "Vision model did not return valid text content",
  "外挂素材缺少 pack_id": "External asset is missing pack_id",
  "AI 返回的 template_prompt 为空": "AI returned an empty template_prompt",
  "请先输入或反推原始 Prompt": "Please enter or reverse-engineer a raw prompt first",
  "AI 规划返回内容不是有效 JSON 格式，请重试或更换文本模型":
    "AI planner output was not valid JSON. Please retry or try another text model",
  "AI 规划返回了空页面列表": "AI planner returned an empty page list",
  "请输入套图主题": "Please enter a series topic",
  "规划模型未返回有效内容": "Planner model did not return valid content",
  "请先为该套图选择生图模型": "Please select an image model for this series first",
  "没有待生成的页面": "No pending pages to generate",
  "部分页面生成失败，请查看分镜详情": "Some pages failed to generate. Check the page details.",
  "套图页面列表已变化，请刷新后重试": "The series pages have changed. Refresh and try again.",
  "当前套图尚无已完成的图片可导出": "No completed images in this series to export yet",
  "请至少填写标题、上传示例图或输入 Prompt 内容":
    "Please enter a title, upload a sample image, or enter a prompt",
  "空路径": "Empty path",
  "根目录不存在": "Root directory does not exist",
  "该条目无图片": "Item has no image",
  "未找到缩略图": "Thumbnail not found",
  "无效路径": "Invalid path",
  "未知协议路由": "Unknown protocol route",
};

const PREFIX_DETAIL_TRANSLATIONS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [
    /^自定义存储目录不可用（(.+)），已自动回退到默认目录$/s,
    (m) => `Custom storage directory unavailable (${translateBackendDetail(m[1])}); reverted to default directory`,
  ],
  [/^目录不可写:\s*(.*)$/s, (m) => `Directory is not writable: ${m[1]}`],
  [/^打开目录失败:\s*(.*)$/s, (m) => `Failed to open folder: ${m[1]}`],
  [/^写入剪贴板失败:\s*(.*)$/s, (m) => `Failed to copy to clipboard: ${m[1]}`],
  [/^文件不存在:\s*(.*)$/s, (m) => `File not found: ${m[1]}`],
  [/^目录不存在:\s*(.*)$/s, (m) => `Directory not found: ${m[1]}`],
  [/^非法越权路径:\s*(.*)$/s, (m) => `Forbidden path outside root: ${m[1]}`],
  [/^解析图片 Base64 失败:\s*(.*)$/s, (m) => `Failed to decode image Base64: ${m[1]}`],
  [/^自定义 Headers JSON 格式有误:\s*(.*)$/s, (m) => `Invalid custom Headers JSON: ${m[1]}`],
  [/^渠道不存在:\s*(.*)$/s, (m) => `Provider not found: ${m[1]}`],
  [/^模型不存在:\s*(.*)$/s, (m) => `Model not found: ${m[1]}`],
  [/^作品资产不存在:\s*(.*)$/s, (m) => `Asset not found: ${m[1]}`],
  [/^生成记录不存在:\s*(.*)$/s, (m) => `Generation record not found: ${m[1]}`],
  [/^生成配方不存在:\s*(.*)$/s, (m) => `Generation recipe not found: ${m[1]}`],
  [/^作品不存在:\s*(.*)$/s, (m) => `Artwork not found: ${m[1]}`],
  [/^灵感模板不存在:\s*(.*)$/s, (m) => `Inspiration template not found: ${m[1]}`],
  [/^素材包不存在:\s*(.*)$/s, (m) => `Asset pack not found: ${m[1]}`],
  [/^素材条目不存在:\s*(.*)$/s, (m) => `Pack item not found: ${m[1]}`],
  [/^套图项目不存在:\s*(.*)$/s, (m) => `Series project not found: ${m[1]}`],
  [/^页面不存在:\s*(.*)$/s, (m) => `Page not found: ${m[1]}`],
  [/^目标图片资产不存在:\s*(.*)$/s, (m) => `Target image asset not found: ${m[1]}`],
  [/^下载生成图片失败:\s*(.*)$/s, (m) => `Failed to download generated image: ${m[1]}`],
  [/^构造参考图表单失败:\s*(.*)$/s, (m) => `Failed to build reference upload form: ${m[1]}`],
  [/^API Key 包含非法字符:\s*(.*)$/s, (m) => `API Key contains invalid characters: ${m[1]}`],
  [/^Base64 解码失败:\s*(.*)$/s, (m) => `Base64 decode failed: ${m[1]}`],
  [/^b64_json 解码失败:\s*(.*)$/s, (m) => `b64_json decode failed: ${m[1]}`],
  [/^解析模板提取 JSON 失败:\s*(.*)$/s, (m) => `Failed to parse extracted template JSON: ${m[1]}`],
  [/^解析素材包清单失败:\s*(.*)$/s, (m) => `Failed to parse pack manifest: ${m[1]}`],
];

function translateBackendDetail(detail: string): string {
  const trimmed = detail.trim();
  if (!trimmed) return "";
  if (trimmed in EXACT_DETAIL_TRANSLATIONS) {
    return EXACT_DETAIL_TRANSLATIONS[trimmed];
  }
  for (const [re, build] of PREFIX_DETAIL_TRANSLATIONS) {
    const match = trimmed.match(re);
    if (match) {
      return build(match);
    }
  }
  return trimmed;
}

export function formatAppError(err: unknown, locale: ResolvedLocale = getLocale()): string {
  const raw = extractErrorMessage(err).trim();
  if (!raw || locale !== "en") {
    return raw;
  }

  for (const [re, build] of APP_ERROR_PREFIXES) {
    const match = raw.match(re);
    if (match) {
      return build(match);
    }
  }

  return translateBackendDetail(raw);
}

export function localizeJobLabel(label: string, locale: ResolvedLocale = getLocale()): string {
  if (locale !== "en") return label;
  if (label === "完善 Prompt 中") return "Refining prompt...";
  if (label === "微调 Prompt 中") return "Polishing prompt...";
  if (label.startsWith("重新生成: ")) {
    return `Regenerating: ${label.slice("重新生成: ".length)}`;
  }
  if (label.startsWith("生成: ")) {
    return `Generating: ${label.slice("生成: ".length)}`;
  }
  if (label.startsWith("套图生成: ")) {
    return `Series batch: ${label.slice("套图生成: ".length)}`;
  }
  return label;
}
