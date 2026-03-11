use anyhow::{Context, Result};
use rmcp::ServiceExt;
use rmcp::transport::io::stdio;
use tonic::transport::Channel;
use tracing::info;

mod server;

pub mod pb {
    tonic::include_proto!("swx");
}

use pb::swarm_x_client::SwarmXClient;
use server::SwxMcpServer;

#[tokio::main]
async fn main() -> Result<()> {
    // Logging goes to stderr — stdout is reserved for MCP JSON-RPC
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::DEBUG)
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .init();

    info!("swx-mcp starting");

    let addr = std::env::var("SWX_GRPC_ADDR")
        .unwrap_or_else(|_| "http://[::1]:50051".into());

    let channel = Channel::from_shared(addr.clone())
        .context("invalid gRPC address")?
        .connect()
        .await
        .context(format!("failed to connect to swxd at {addr}"))?;

    let client = SwarmXClient::new(channel);
    let server = SwxMcpServer::new(client);

    info!("connected to swxd, serving MCP over stdio");

    let service = server
        .serve(stdio())
        .await
        .context("failed to start MCP service")?;

    service
        .waiting()
        .await
        .context("MCP service terminated unexpectedly")?;

    Ok(())
}
