use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("数据库错误: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("文件读写错误: {0}")]
    Io(#[from] std::io::Error),

    #[error("网络请求错误: {0}")]
    Http(#[from] reqwest::Error),

    #[error("JSON 解析错误: {0}")]
    Json(#[from] serde_json::Error),

    #[error("图像处理错误: {0}")]
    Image(#[from] image::ImageError),

    #[error("服务商接口错误 ({status}): {message}")]
    Provider { status: u16, message: String },

    #[error("协议解析错误: {0}")]
    Protocol(String),

    #[error("未找到目标资源: {0}")]
    NotFound(String),

    #[error("参数校验失败: {0}")]
    Validation(String),

    #[error("路径访问被拒绝: {0}")]
    Forbidden(String),

    #[error("任务已取消")]
    Cancelled,

    #[error("密钥存储错误: {0}")]
    Secret(String),
}

#[derive(Debug, Serialize)]
struct SerializedError {
    code: &'static str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let code = match self {
            AppError::Database(_) => "DATABASE_ERROR",
            AppError::Io(_) => "IO_ERROR",
            AppError::Http(_) => "HTTP_ERROR",
            AppError::Json(_) => "JSON_ERROR",
            AppError::Image(_) => "IMAGE_ERROR",
            AppError::Provider { .. } => "PROVIDER_ERROR",
            AppError::Protocol(_) => "PROTOCOL_ERROR",
            AppError::NotFound(_) => "NOT_FOUND",
            AppError::Validation(_) => "VALIDATION_ERROR",
            AppError::Forbidden(_) => "FORBIDDEN",
            AppError::Cancelled => "CANCELLED",
            AppError::Secret(_) => "SECRET_ERROR",
        };
        SerializedError {
            code,
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;
