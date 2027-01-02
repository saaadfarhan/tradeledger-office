use rusqlite::{Connection, OptionalExtension};
use rusqlite::functions::FunctionFlags;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::path::Path;
use std::sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, Ordering}};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use std::io::{Read, Write};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use openssl::ssl::{SslAcceptor, SslConnector, SslFiletype, SslMethod, SslVerifyMode};
use tauri::Manager;
use tauri::Emitter;
use tauri::webview::DownloadEvent;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use rand::RngCore;
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};
use pbkdf2::pbkdf2_hmac;
use sha2::Sha256;
use sha2::Digest;
use ed25519_dalek::{Signature, SigningKey, Verifier, VerifyingKey};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use chacha20poly1305::{aead::{Aead, KeyInit}, XChaCha20Poly1305, XNonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use openssl::{asn1::Asn1Time, hash::MessageDigest, pkey::{PKey, Private}, rsa::Rsa, x509::{extension::{BasicConstraints, ExtendedKeyUsage, KeyUsage}, X509, X509NameBuilder}};

/// Webview zoom percentage shared by menu, keyboard, and toolbar zoom actions.
static APP_ZOOM_PERCENT: AtomicU64 = AtomicU64::new(100);

struct OfficeDb(Arc<Mutex<Connection>>);
type ScreenshotDownloads = Arc<Mutex<HashMap<String, (PathBuf, String)>>>;
#[derive(Default)]
struct OfficeServerState(Mutex<Option<RunningOfficeServer>>);
#[derive(Clone, Serialize)]
struct OfficeServerInfo { urls: Vec<String>, fingerprint: String, port: u16 }
struct RunningOfficeServer { info: OfficeServerInfo, stop: Arc<AtomicBool>, thread: Option<JoinHandle<()>> }
#[derive(Deserialize)]
struct RemoteConnectionInput { url: String, fingerprint: String }
#[derive(Deserialize)]
struct RemoteRpcInput { channel: String, args: Vec<serde_json::Value> }
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct RemoteSyncStatus {
  state: String,
  connected: bool,
  last_synced_at: Option<u64>,
  last_error: Option<String>,
  retry_in_ms: Option<u64>,
  revision: Option<u64>,
  using_cached_data: bool,
}
#[derive(Default)]
struct RemoteAuthState {
  token: Mutex<Option<String>>,
  session: Mutex<Option<OfficeSession>>,
  auth_required: AtomicBool,
  loaded: AtomicBool,
  event_generation: std::sync::atomic::AtomicU64,
  last_probe_ms: AtomicU64,
  sync: Mutex<RemoteSyncStatus>,
}
#[derive(Clone,Default)]
struct OfficeRpcEventState(Arc<OfficeRpcEventBus>);
#[derive(Default)]
struct OfficeRpcEventBus {
  listeners:Mutex<HashMap<u64,std::sync::mpsc::Sender<()>>>,
  next_id:std::sync::atomic::AtomicU64,
  revision:AtomicU64,
  last_change_at:AtomicU64,
  last_change_channel:Mutex<Option<String>>,
}
const RPC_BODY_LIMIT: usize = 32 * 1024 * 1024;
const RPC_RESPONSE_HEADER_LIMIT: usize = 64 * 1024;
#[derive(Default)]
struct RpcAdminUnlockState(Mutex<HashMap<String,(u64,u32,u64)>>);
#[derive(Default)]
struct AuthState(Arc<Mutex<AuthData>>);
#[derive(Default)]
struct AuthData { session: Option<OfficeSession>, login_failures: HashMap<String, (u32, u64)>, admin_failures: HashMap<String, (u32, u64)>, admin_unlocks: HashMap<String, u64> }
#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct OfficeSession { username: String, permissions: Vec<String>, is_administrator: bool }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UserPermissionPreset {
  name: String,
  description: String,
  permissions: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuditEvent {
  event_time: String,
  username: String,
  action: String,
  details: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DataDependency {
  source_table: String,
  source_field: String,
  target_table: String,
  target_field: String,
  kind: String,
  behavior: String,
  count: i64,
  resolved_count: i64,
}

#[derive(Serialize)]
struct ItemAttributes {
  brands: Vec<String>,
  categories: Vec<String>,
  #[serde(default)]
  units: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ItemCategory {
  id: i64,
  name: String,
  description: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StockMovement {
  id: i64,
  date: String,
  document: String,
  #[serde(rename = "type")]
  movement_type: String,
  item_code: String,
  location: String,
  quantity: f64,
  rate: f64,
  amount: f64,
  brand: String,
  category: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpeningBalance {
  id: i64,
  date: String,
  document: String,
  item_code: String,
  item_description: Option<String>,
  location: String,
  quantity: f64,
  rate: f64,
  amount: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ItemBrandUsage {
  items: i64,
  challan_lines: i64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ItemBrandDeletion { attributes: ItemAttributes, usage: ItemBrandUsage }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Account { code: String, description: String, parent_code: Option<String>, opening_balance: f64, opening_balance_side: String, closing_balance: f64, phone_no: String, ntn_number: String, mobile_no: String, gst_no: String, address: String, bank_name: String, bank_branch: String, system_managed: bool }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item { code: String, description: String, unit: String, item_rate: f64, sale_rate: f64, purchase_rate: f64, stock_quantity: f64, brands: Vec<String>, categories: Vec<String>, #[serde(default)] stock_breakdown: Vec<ItemStockBreakdown> }
#[derive(Serialize, Clone)] #[serde(rename_all="camelCase")] struct ItemStockBreakdown { brand:String, category:String, location:String, quantity:f64 }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChallanLine { line_number: i64, item_code: String, #[serde(skip_serializing_if = "Option::is_none")] item_label: Option<String>, quantity: f64, rate: f64, purchase_rate: f64, additional_rate_percent: f64, sale_rate: f64, amount: f64, discount_percent: f64, discount_amount: f64, brand: String, category: String, unit: String }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Challan { number: String, #[serde(rename = "type")] kind: String, date: String, description: String, party: String, location: String, add_on: f64, reduction: f64, total: f64, due_date: String, payment_status: String, paid_amount: f64, remaining_amount: f64, voucher_number: String, lines: Vec<ChallanLine> }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChallanInputLine { item_code: Option<String>, item_label: Option<String>, quantity: f64, rate: Option<f64>, purchase_rate: Option<f64>, additional_rate_percent: Option<f64>, sale_rate: Option<f64>, amount: Option<f64>, discount_percent: Option<f64>, discount_amount: Option<f64>, brand: Option<String>, category: Option<String>, unit: Option<String> }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChallanInput { number: String, #[serde(rename = "type")] kind: Option<String>, date: String, description: Option<String>, party: String, location: String, #[serde(default)] add_on: Option<f64>, #[serde(default)] reduction: Option<f64>, #[serde(default)] due_date: Option<String>, lines: Vec<ChallanInputLine>, __baseline: Option<serde_json::Value> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Cheque { number: String, received_date: String, date: String, party: String, amount: f64, status: String, check_number: String, direction: String, bank_account_code: String, bank_name: String, bank_branch: String, bank_account_number: String, cleared_date: String }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VoucherLine { line_number: i64, account_code: String, debit: f64, credit: f64, payment_method: String, cheque_number: String, narration: String, system_generated: bool }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Voucher { number: String, date: String, narration: Option<String>, reference: Option<String>, #[serde(rename = "type")] kind: String, payment_method: String, cheque_number: String, is_auto: bool, source_challan: String, allocations: Vec<AllocationInput>, lines: Vec<VoucherLine> }
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AllocationInput { challan_number: String, allocated_amount: f64 }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChequeInput { number:String, #[serde(default)] received_date:Option<String>, date:String, party:String, amount:f64, status:String, check_number:Option<String>, bank_name:Option<String>, bank_branch:Option<String>, bank_account_number:Option<String>, direction:Option<String>, bank_account_code:Option<String>, cleared_date:Option<String>, __baseline:Option<serde_json::Value> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DatabaseVerification { ok: bool, integrity: Vec<String>, foreign_key_violations: Vec<serde_json::Value>, opening_balance_check: OpeningBalanceCheck, table_counts: std::collections::BTreeMap<String, i64>, checked_at: String }
#[derive(Serialize)]
struct OpeningBalanceCheck { debits: f64, credits: f64, difference: f64 }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OfficeUser { username: String, permissions: Vec<String>, mac_address: String, is_administrator: bool }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthorizedDevice { device_id: String, username: String, name: String, fingerprint: String, created_at: String, revoked_at: String }

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompanyProfile { name: String, address: String, phone: String, fiscal_year: String, logo_path: String }

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BootstrapRequest { version: u8, request_id: String, installation_public_key: String, #[serde(default)] first_admin_username: Option<String> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallationApprovalStatus { authorized: bool, request: Option<BootstrapRequest>, authorized_first_admin_username: Option<String>, error: Option<String> }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupInput { username: String, password: String }

fn bootstrap_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir=app.path().app_data_dir().map_err(|e|e.to_string())?; std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?; Ok(dir)
}

fn config_directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}
fn atomic_config_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
  let temp = path.with_extension("json.tmp");
  std::fs::write(&temp, bytes).map_err(|e| e.to_string())?;
  #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?; }
  std::fs::rename(temp, path).map_err(|e| e.to_string())
}
#[tauri::command(rename="connection:get")]
fn connection_get(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
  let path = config_directory(&app)?.join("office-connection.json");
  if !path.exists() { return Ok(serde_json::json!({"mode":"local"})); }
  let bytes = std::fs::read(&path).map_err(|error|format!("Could not read saved office connection at {}: {error}",path.display()))?;
  let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|error|format!("Saved office connection at {} is not valid JSON: {error}",path.display()))?;
  let url = value["url"].as_str().ok_or("Saved office connection is missing the server address. Open Office connection and enter the details again.")?;
  let fingerprint = value["fingerprint"].as_str().ok_or("Saved office connection is missing the certificate fingerprint. Open Office connection and enter the details again.")?;
  Ok(serde_json::json!({"mode":"remote","url":url,"fingerprint":fingerprint}))
}
#[tauri::command(rename="connection:configure-remote")]
fn connection_configure_remote(app: tauri::AppHandle, value: RemoteConnectionInput, remote:tauri::State<'_,RemoteAuthState>, auth:tauri::State<'_,AuthState>) -> Result<serde_json::Value, String> {
  let url = value.url.trim(); let fingerprint = value.fingerprint.chars().filter(|c| *c != ':' && !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
  let parsed = url::Url::parse(url).map_err(|_| "Office server address must be an HTTPS origin, such as https://192.168.1.20:48391")?;
  if parsed.scheme() != "https" || parsed.host_str().is_none() || parsed.username() != "" || parsed.password().is_some() || parsed.path() != "/" || parsed.query().is_some() || parsed.fragment().is_some() { return Err("Office server address must be an HTTPS origin, such as https://192.168.1.20:48391".into()); }
  if fingerprint.len() != 64 || !fingerprint.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("Server certificate fingerprint must be 64 hexadecimal characters".into()); }
  let path = config_directory(&app)?.join("office-connection.json");
  let bytes = serde_json::to_vec(&serde_json::json!({"url":url,"fingerprint":value.fingerprint.trim()})).map_err(|e| e.to_string())?;
  atomic_config_write(&path, &bytes).map_err(|error|format!("Could not save office connection to {}: {error}",path.display()))?;
  *remote.token.lock().map_err(|e|e.to_string())?=None;
  if let Ok(mut saved)=remote.session.lock(){*saved=None;}
  remote.auth_required.store(false,Ordering::SeqCst);
  remote.loaded.store(true,Ordering::SeqCst);
  remote.event_generation.fetch_add(1,Ordering::SeqCst);
  clear_remote_session(&app);
  clear_remote_cache(&app);
  if let Ok(mut status)=remote.sync.lock(){*status=RemoteSyncStatus{state:"signed_out".into(),..RemoteSyncStatus::default()};}
  auth.0.lock().map_err(|e|e.to_string())?.session=None;
  emit_sync_status(&app);
  Ok(serde_json::json!({"mode":"remote","url":url,"fingerprint":value.fingerprint.trim()}))
}
#[tauri::command(rename="connection:use-local")]
fn connection_use_local(app: tauri::AppHandle, remote:tauri::State<'_,RemoteAuthState>, auth:tauri::State<'_,AuthState>) -> Result<serde_json::Value, String> {
  let path = config_directory(&app)?.join("office-connection.json");
  if path.exists() { std::fs::remove_file(&path).map_err(|error|format!("Could not remove saved office connection at {}: {error}",path.display()))?; }
  *remote.token.lock().map_err(|e|e.to_string())?=None;
  if let Ok(mut saved)=remote.session.lock(){*saved=None;}
  remote.auth_required.store(false,Ordering::SeqCst);
  remote.loaded.store(true,Ordering::SeqCst);
  remote.event_generation.fetch_add(1,Ordering::SeqCst);
  clear_remote_session(&app);
  clear_remote_cache(&app);
  if let Ok(mut status)=remote.sync.lock(){*status=RemoteSyncStatus::default();}
  auth.0.lock().map_err(|e|e.to_string())?.session=None;
  emit_sync_status(&app);
  Ok(serde_json::json!({"mode":"local"}))
}
fn sync_status_value(app:&tauri::AppHandle)->serde_json::Value {
  let mode=connection_get(app.clone()).ok().and_then(|value|value["mode"].as_str().map(str::to_owned)).unwrap_or_else(||"local".to_owned());
  if mode=="remote" {
    let status=app.state::<RemoteAuthState>().sync.lock().map(|value|value.clone()).unwrap_or_default();
    let state=if status.state.is_empty(){"signed_out"}else{status.state.as_str()};
    serde_json::json!({
      "mode":"remote",
      "state":state,
      "connected":status.connected,
      "lastSyncedAt":status.last_synced_at,
      "lastError":status.last_error,
      "retryInMs":status.retry_in_ms,
      "revision":status.revision,
      "usingCachedData":status.using_cached_data,
    })
  } else {
    let running=app.state::<OfficeServerState>().0.lock().ok().and_then(|value|value.as_ref().map(|server|server.info.clone()));
    let events=app.state::<OfficeRpcEventState>();
    let connected_clients=events.0.listeners.lock().map(|listeners|listeners.len()).unwrap_or(0);
    let revision=events.0.revision.load(Ordering::SeqCst);
    let last_change=events.0.last_change_at.load(Ordering::SeqCst);
    let last_channel=events.0.last_change_channel.lock().ok().and_then(|value|value.clone());
    let last_change_at=if last_change>0{Some(last_change)}else{None::<u64>};
    let host=running.map(|info|serde_json::json!({
      "urls":info.urls,
      "port":info.port,
      "fingerprint":info.fingerprint,
      "connectedClients":connected_clients,
      "revision":revision,
      "lastChangeAt":last_change_at,
      "lastChangeChannel":last_channel,
    }));
    serde_json::json!({
      "mode":"local",
      "state":if host.is_some(){"hosting"}else{"local"},
      "connected":true,
      "lastSyncedAt":last_change_at,
      "lastError":null,
      "retryInMs":null,
      "revision":revision,
      "hosting":host.is_some(),
      "host":host,
    })
  }
}
fn emit_sync_status(app:&tauri::AppHandle) {
  let _=app.emit("sync:status-changed",sync_status_value(app));
}
fn update_remote_sync(app:&tauri::AppHandle, update:impl FnOnce(&mut RemoteSyncStatus)) {
  {
    let state=app.state::<RemoteAuthState>();
    if let Ok(mut status)=state.sync.lock(){update(&mut status);}
  }
  emit_sync_status(app);
}
#[tauri::command(rename="sync:status")]
fn sync_status(app:tauri::AppHandle)->serde_json::Value { sync_status_value(&app) }
#[tauri::command(rename="sync:broadcast")]
fn sync_broadcast(app:tauri::AppHandle) {
  let events=app.state::<OfficeRpcEventState>().inner().clone();
  rpc_publish_change(&app,&events,"local");
}
fn clear_legacy_auto_login_scope(scope: &str) {
  if scope.is_empty() || scope.len() > 1024 { return; }
  let account = format!("auto-login:{}", hex::encode(sha2::Sha256::digest(scope.as_bytes())));
  if let Ok(entry) = keyring::Entry::new("TradeLedger", &account) {
    let _ = entry.delete_credential();
  }
}
fn clear_legacy_auto_login_credentials(app: &tauri::AppHandle) {
  clear_legacy_auto_login_scope("local");
  if let Ok(connection) = connection_get(app.clone()) {
    if connection["mode"] == "remote" {
      if let Some(url) = connection["url"].as_str() {
        let fingerprint = connection["fingerprint"].as_str().unwrap_or("").chars().filter(|c| *c != ':' && !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
        let identity = if fingerprint.is_empty() { url.trim().to_owned() } else { fingerprint };
        if !identity.is_empty() { clear_legacy_auto_login_scope(&format!("remote:{identity}")); }
      }
    }
  }
}
fn device_credential_path(app:&tauri::AppHandle)->Result<PathBuf,String>{
  Ok(bootstrap_dir(app)?.join("office-device-credential.json"))
}
fn device_credential_encryption_key(entry:&keyring::Entry)->Result<Option<[u8;32]>,String>{
  match entry.get_password(){
    Ok(encoded)=>{
      let bytes=BASE64.decode(encoded.trim()).map_err(|_|"Saved office device credential is unavailable".to_string())?;
      let key:[u8;32]=bytes.try_into().map_err(|_|"Saved office device credential is unavailable".to_string())?;
      Ok(Some(key))
    }
    Err(keyring::Error::NoEntry)=>Ok(None),
    Err(error)=>Err(format!("Saved office device credential is unavailable: {error}")),
  }
}
fn save_device_credential(app:&tauri::AppHandle,saved:&str)->Result<(),String>{
  let mut key=[0u8;32];rand::thread_rng().fill_bytes(&mut key);
  let entry=keyring::Entry::new("TradeLedger","office-device-credential-key").map_err(|e|format!("Secure OS credential storage is unavailable: {e}"))?;
  entry.set_password(&BASE64.encode(key)).map_err(|e|format!("Secure OS credential storage is unavailable: {e}"))?;
  let cipher=XChaCha20Poly1305::new_from_slice(&key).map_err(|e|e.to_string())?;
  let mut nonce=[0u8;24];rand::thread_rng().fill_bytes(&mut nonce);
  let ciphertext=cipher.encrypt(XNonce::from_slice(&nonce),saved.as_bytes()).map_err(|_|"Could not protect the office device credential".to_string())?;
  let envelope=serde_json::to_vec(&serde_json::json!({"version":1,"nonce":BASE64.encode(nonce),"ciphertext":BASE64.encode(ciphertext)})).map_err(|e|e.to_string())?;
  atomic_config_write(&device_credential_path(app)?,&envelope)?;
  if let Ok(legacy)=keyring::Entry::new("TradeLedger","office-device-credential"){let _=legacy.delete_credential();}
  Ok(())
}
fn load_device_credential(app:&tauri::AppHandle)->Result<Option<String>,String>{
  let path=device_credential_path(app)?;
  if path.is_file(){
    let bytes=std::fs::read(&path).map_err(|_|"Saved office device credential is unavailable".to_string())?;
    let envelope:serde_json::Value=serde_json::from_slice(&bytes).map_err(|_|"Saved office device credential is invalid".to_string())?;
    if envelope["version"].as_i64()==Some(1)&&envelope["nonce"].is_string()&&envelope["ciphertext"].is_string(){
      let nonce=BASE64.decode(envelope["nonce"].as_str().unwrap_or("")).map_err(|_|"Saved office device credential is invalid".to_string())?;
      let ciphertext=BASE64.decode(envelope["ciphertext"].as_str().unwrap_or("")).map_err(|_|"Saved office device credential is invalid".to_string())?;
      if nonce.len()!=24{return Err("Saved office device credential is invalid".into())}
      let entry=keyring::Entry::new("TradeLedger","office-device-credential-key").map_err(|e|format!("Secure device credential is unavailable: {e}"))?;
      let Some(key)=device_credential_encryption_key(&entry)? else{return Ok(None)};
      let cipher=XChaCha20Poly1305::new_from_slice(&key).map_err(|e|e.to_string())?;
      let plain=cipher.decrypt(XNonce::from_slice(&nonce),ciphertext.as_ref()).map_err(|_|"Saved office device credential cannot be opened".to_string())?;
      return String::from_utf8(plain).map(Some).map_err(|_|"Saved office device credential is invalid".to_string());
    }
  }
  let entry=keyring::Entry::new("TradeLedger","office-device-credential").map_err(|e|format!("Secure device credential is unavailable: {e}"))?;
  match entry.get_password(){
    Ok(saved)=>Ok(Some(saved)),
    Err(_)=>Ok(None),
  }
}
fn error_chain(error:&(dyn std::error::Error+'static))->String{
  let mut parts=Vec::new();
  let mut current=Some(error);
  while let Some(cause)=current{
    let text=cause.to_string();
    if text.trim().is_empty(){break}
    if !parts.iter().any(|part|part==&text){parts.push(text);}
    current=cause.source();
  }
  parts.join(": ")
}
fn connect_office_server(host:&str,port:u16)->Result<TcpStream,String>{
  let addresses=(host,port).to_socket_addrs().map_err(|error|format!("Could not resolve office server address {host}:{port}: {}",error_chain(&error)))?.collect::<Vec<_>>();
  if addresses.is_empty(){return Err(format!("Office server address {host}:{port} did not resolve to any IP address"))}
  let (sender,receiver)=std::sync::mpsc::channel();
  for address in &addresses{
    let sender=sender.clone();
    let address=*address;
    let _=thread::Builder::new().name("tradeledger-office-connect".into()).spawn(move||{
      let result=TcpStream::connect_timeout(&address,Duration::from_secs(4));
      let _=sender.send((address,result));
    });
  }
  drop(sender);
  let deadline=Instant::now()+Duration::from_secs(5);
  let mut failures=Vec::new();
  let mut timed_out=0usize;
  for _ in 0..addresses.len(){
    let remaining=deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero(){timed_out+=1;continue}
    match receiver.recv_timeout(remaining){
      Ok((_,Ok(stream)))=>{let _=stream.set_nodelay(true);return Ok(stream)}
      Ok((address,Err(error)))=>{
        if error.kind()==std::io::ErrorKind::TimedOut||error.kind()==std::io::ErrorKind::WouldBlock{timed_out+=1;}
        failures.push(format!("{address}: {}",error_chain(&error)));
      }
      Err(_)=>{timed_out+=1;break}
    }
  }
  if failures.is_empty(){failures.push(format!("connection attempts did not complete within 5 seconds"));}
  let all_timed_out=timed_out>=addresses.len();
  let guidance=if all_timed_out{
    format!("Connection attempts timed out. On the server computer, confirm shared office access is running, the address is the server's current LAN IP, and inbound TCP port {port} is allowed in the firewall (Windows Firewall, ufw, or firewalld).")
  }else{
    format!("Check that the server is running, the server address and port are correct, and firewall allows TCP port {port}.")
  };
  Err(format!("Could not connect to office server {host}:{port}. Attempted {} in parallel: {}. {guidance}",if addresses.len()==1{"1 address".to_owned()}else{format!("{} addresses",addresses.len())},failures.join("; ")))
}
fn open_office_connection(app:&tauri::AppHandle,connection:&serde_json::Value,missing_credential:&str,read_timeout:Duration)->Result<(openssl::ssl::SslStream<TcpStream>,String),String>{
  let raw_url=connection["url"].as_str().ok_or("Saved shared-office connection is missing the server address. Open Office connection and enter the server details again.")?;
  let endpoint=url::Url::parse(raw_url).map_err(|error|format!("Saved office server address '{raw_url}' is invalid: {error}"))?;
  let host=endpoint.host_str().ok_or_else(||format!("Saved office server address '{raw_url}' has no host name"))?;
  let port=endpoint.port_or_known_default().ok_or_else(||format!("Saved office server address '{raw_url}' has no port number"))?;
  let expected=connection["fingerprint"].as_str().unwrap_or("").chars().filter(|c|*c!=':'&&!c.is_whitespace()).collect::<String>().to_ascii_lowercase();
  if expected.len()!=64||!expected.bytes().all(|byte|byte.is_ascii_hexdigit()){
    return Err("Saved shared-office certificate fingerprint is invalid. Open Office connection and enter the server details again.".into());
  }
  let credential=load_device_credential(app)?.ok_or_else(||missing_credential.to_owned())?;
  let credential:serde_json::Value=serde_json::from_str(&credential).map_err(|error|format!("Saved office device credential is not valid JSON: {error}"))?;
  let certificate_text=credential["certificate"].as_str().ok_or("Saved office device credential is missing its certificate")?;
  let private_key_text=credential["privateKey"].as_str().ok_or("Saved office device credential is missing its private key")?;
  let certificate=X509::from_pem(certificate_text.as_bytes()).map_err(|error|format!("Saved office device certificate cannot be parsed: {}",error_chain(&error)))?;
  let private_key=PKey::private_key_from_pem(private_key_text.as_bytes()).map_err(|error|format!("Saved office device private key cannot be parsed: {}",error_chain(&error)))?;
  let mut connector=SslConnector::builder(SslMethod::tls()).map_err(|error|format!("Could not initialize TLS for office server {host}:{port}: {}",error_chain(&error)))?;
  connector.set_verify(SslVerifyMode::NONE);
  connector.set_certificate(&certificate).map_err(|error|format!("Could not configure office device certificate for {host}:{port}: {}",error_chain(&error)))?;
  connector.set_private_key(&private_key).map_err(|error|format!("Could not configure office device private key for {host}:{port}: {}",error_chain(&error)))?;
  connector.check_private_key().map_err(|error|format!("Office device private key does not match its certificate: {}",error_chain(&error)))?;
  let tcp=connect_office_server(host,port)?;
  tcp.set_read_timeout(Some(read_timeout)).map_err(|error|format!("Could not set read timeout for office server {host}:{port}: {}",error_chain(&error)))?;
  tcp.set_write_timeout(Some(Duration::from_secs(15))).map_err(|error|format!("Could not set write timeout for office server {host}:{port}: {}",error_chain(&error)))?;
  let stream=connector.build().connect(host,tcp).map_err(|error|format!("TLS handshake with office server {host}:{port} failed: {}",error_chain(&error)))?;
  let peer=stream.ssl().peer_certificate().ok_or_else(||format!("Office server {host}:{port} did not present a TLS certificate"))?;
  let der=peer.to_der().map_err(|error|format!("Could not read the TLS certificate from office server {host}:{port}: {}",error_chain(&error)))?;
  let fingerprint=openssl::sha::sha256(&der).iter().map(|byte|format!("{byte:02x}")).collect::<String>();
  if fingerprint!=expected{
    return Err(format!("Office server certificate fingerprint mismatch for {host}:{port}. Expected {expected}, received {fingerprint}. Re-check the certificate fingerprint shown on the office server."));
  }
  let host_header=endpoint.host().map(|value|value.to_string()).unwrap_or_else(||host.to_owned());
  Ok((stream,format!("{host_header}:{port}")))
}
fn remote_session_path(app:&tauri::AppHandle)->Result<PathBuf,String>{
  Ok(bootstrap_dir(app)?.join("office-remote-session.json"))
}
fn remote_session_key()->Option<[u8;32]>{
  let entry=keyring::Entry::new("TradeLedger","office-remote-session-key").ok()?;
  if let Ok(encoded)=entry.get_password(){
    if let Ok(bytes)=BASE64.decode(encoded.trim()){
      if let Ok(key)=bytes.try_into(){return Some(key)}
    }
  }
  let mut key=[0u8;32];
  rand::thread_rng().fill_bytes(&mut key);
  if entry.set_password(&BASE64.encode(key)).is_ok(){Some(key)}else{None}
}
fn save_remote_session(app:&tauri::AppHandle,token:Option<&str>,session:&OfficeSession){
  let Ok(path)=remote_session_path(app) else{return};
  let Some(key)=remote_session_key() else{return};
  let Ok(plain)=serde_json::to_vec(&serde_json::json!({"version":1,"token":token,"session":session})) else{return};
  let Ok(cipher)=XChaCha20Poly1305::new_from_slice(&key) else{return};
  let mut nonce=[0u8;24];
  rand::thread_rng().fill_bytes(&mut nonce);
  let Ok(ciphertext)=cipher.encrypt(XNonce::from_slice(&nonce),plain.as_ref()) else{return};
  let Ok(envelope)=serde_json::to_vec(&serde_json::json!({"version":1,"nonce":BASE64.encode(nonce),"ciphertext":BASE64.encode(ciphertext)})) else{return};
  let _=atomic_config_write(&path,&envelope);
}
fn load_remote_session(app:&tauri::AppHandle)->Option<(Option<String>,OfficeSession)>{
  let path=remote_session_path(app).ok()?;
  if !path.is_file(){return None}
  let bytes=std::fs::read(&path).ok()?;
  let envelope:serde_json::Value=serde_json::from_slice(&bytes).ok()?;
  if envelope["version"].as_i64()!=Some(1){return None}
  let nonce=BASE64.decode(envelope["nonce"].as_str()?).ok()?;
  let ciphertext=BASE64.decode(envelope["ciphertext"].as_str()?).ok()?;
  if nonce.len()!=24{return None}
  let key=remote_session_key()?;
  let cipher=XChaCha20Poly1305::new_from_slice(&key).ok()?;
  let plain=cipher.decrypt(XNonce::from_slice(&nonce),ciphertext.as_ref()).ok()?;
  let value:serde_json::Value=serde_json::from_slice(&plain).ok()?;
  let session:OfficeSession=serde_json::from_value(value["session"].clone()).ok()?;
  let token=value["token"].as_str().map(str::to_owned);
  Some((token,session))
}
fn clear_remote_session(app:&tauri::AppHandle){
  if let Ok(path)=remote_session_path(app){let _=std::fs::remove_file(path);}
}
fn remote_cache_directory(app:&tauri::AppHandle)->Result<PathBuf,String>{
  let directory=bootstrap_dir(app)?.join("remote-cache");
  std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;
  Ok(directory)
}
fn clear_remote_cache(app:&tauri::AppHandle){
  if let Ok(directory)=remote_cache_directory(app){let _=std::fs::remove_dir_all(directory);}
}
fn is_cacheable_channel(channel:&str)->bool{
  matches!(channel,
    "auth:status"|
    "company:get"|"company:logo"|
    "dashboard:get"|"dashboard:preferences:get"|
    "accounts:list"|"items:list"|"items:attributes"|"items:categories"|"items:brand:usage"|
    "pendingGoods:list"|"challans:list"|"cheques:list"|"vouchers:list"|
    "stock:locations"|"stock:quantity"|"stock:movements"|"stock:openings"|
    "audit:list"|"audit:dependencies"|"reports:run")
}
fn remote_cache_path(app:&tauri::AppHandle,username:&str,channel:&str,args:&[serde_json::Value])->Result<PathBuf,String>{
  let args=serde_json::to_string(args).map_err(|e|e.to_string())?;
  let digest=hex::encode(sha2::Sha256::digest(format!("{username}\0{channel}\0{args}").as_bytes()));
  Ok(remote_cache_directory(app)?.join(format!("{digest}.json")))
}
fn save_remote_cache(app:&tauri::AppHandle,username:&str,channel:&str,args:&[serde_json::Value],value:&serde_json::Value){
  if !is_cacheable_channel(channel){return}
  let Ok(path)=remote_cache_path(app,username,channel,args) else{return};
  let Ok(bytes)=serde_json::to_vec(&serde_json::json!({"version":1,"username":username,"channel":channel,"savedAt":now_ms(),"value":value})) else{return};
  let _=atomic_config_write(&path,&bytes);
}
fn load_remote_cache(app:&tauri::AppHandle,username:&str,channel:&str,args:&[serde_json::Value])->Option<(serde_json::Value,u64)>{
  if !is_cacheable_channel(channel){return None}
  let path=remote_cache_path(app,username,channel,args).ok()?;
  let bytes=std::fs::read(&path).ok()?;
  let envelope:serde_json::Value=serde_json::from_slice(&bytes).ok()?;
  if envelope["version"].as_i64()!=Some(1)||envelope["username"].as_str()!=Some(username)||envelope["channel"].as_str()!=Some(channel){return None}
  Some((envelope["value"].clone(),envelope["savedAt"].as_u64().unwrap_or(0)))
}
fn remote_cached_value(app:&tauri::AppHandle,channel:&str,args:&[serde_json::Value])->Option<(serde_json::Value,u64)>{
  let state=app.state::<RemoteAuthState>();
  let session=state.session.lock().ok()?.clone()?;
  load_remote_cache(app,&session.username,channel,args)
}
fn ensure_remote_session_loaded(app:&tauri::AppHandle){
  let state=app.state::<RemoteAuthState>();
  if state.loaded.swap(true,Ordering::SeqCst){return}
  let mode=connection_get(app.clone()).ok().and_then(|value|value["mode"].as_str().map(str::to_owned)).unwrap_or_else(||"local".to_owned());
  if mode!="remote"{return}
  let Some((token,session))=load_remote_session(app) else{return};
  if let Ok(mut saved)=state.session.lock(){*saved=Some(session.clone());}
  if let Ok(mut stored)=state.token.lock(){*stored=token.clone();}
  if let Some(token)=token{
    let generation=state.event_generation.fetch_add(1,Ordering::SeqCst)+1;
    let app=app.clone();
    let _=thread::Builder::new().name("tradeledger-office-events".into()).spawn(move||remote_event_loop(app,token,generation));
  }else{
    state.auth_required.store(true,Ordering::SeqCst);
    update_remote_sync(app,|sync|{
      sync.state="auth_required".into();
      sync.connected=false;
      sync.last_error=Some("Sign-in expired on the office server. Sign out and sign in again to resume live sync.".into());
      sync.retry_in_ms=None;
      sync.using_cached_data=true;
    });
  }
}
fn remote_error_is_transport(error:&str)->bool{
  error.starts_with("Could not connect to office server")||
  error.starts_with("Could not resolve office server")||
  error.starts_with("Could not send ")||
  error.starts_with("Could not read response")||
  error.starts_with("TLS handshake")||
  (error.starts_with("Office server ")&&(error.contains("response for")||error.contains("update stream")||error.contains("closed")||error.contains("did not present")))
}
fn remote_rpc_request(app:&tauri::AppHandle,request:RemoteRpcInput,token:Option<String>)->Result<(serde_json::Value,Option<String>),String>{
  let connection=connection_get(app.clone())?;
  let channel=request.channel.clone();
  let (mut stream,server)=open_office_connection(app,&connection,"Import an office device credential before connecting to the shared office",Duration::from_secs(15))?;
  let body=serde_json::to_vec(&serde_json::json!({"channel":channel,"args":request.args})).map_err(|error|format!("Could not encode '{channel}' request for office server {server}: {error}"))?;
  let mut headers=format!("POST /rpc HTTP/1.1\r\nHost: {server}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n",body.len());
  if let Some(token)=token.as_ref(){headers.push_str(&format!("authorization: Bearer {token}\r\n"));}
  headers.push_str("\r\n");
  stream.write_all(headers.as_bytes()).and_then(|_|stream.write_all(&body)).and_then(|_|stream.flush()).map_err(|error|format!("Could not send '{channel}' request to office server {server}: {}",error_chain(&error)))?;
  let mut response=Vec::new();
  let mut read_chunk=[0u8;64*1024];
  loop {
    let count=stream.read(&mut read_chunk).map_err(|error|format!("Could not read response for '{channel}' from office server {server}: {}",error_chain(&error)))?;
    if count==0{break}
    response.extend_from_slice(&read_chunk[..count]);
    if response.len()>RPC_BODY_LIMIT+RPC_RESPONSE_HEADER_LIMIT{return Err(format!("Office server {server} response for '{channel}' exceeds the 32 MB limit ({} bytes received)",response.len()))}
  }
  let boundary=response.windows(4).position(|w|w==b"\r\n\r\n").ok_or_else(||format!("Office server {server} returned an invalid HTTP response for '{channel}': missing header terminator after {} bytes",response.len()))?;
  let header=String::from_utf8_lossy(&response[..boundary]);
  let status_line=header.lines().next().unwrap_or("").trim();
  let status=status_line.split_whitespace().nth(1).and_then(|value|value.parse::<u16>().ok()).ok_or_else(||format!("Office server {server} returned an invalid HTTP status line for '{channel}': '{status_line}'"))?;
  let content_length=header.lines().find_map(|line|line.to_ascii_lowercase().strip_prefix("content-length:").and_then(|n|n.trim().parse::<usize>().ok())).ok_or_else(||format!("Office server {server} response for '{channel}' (HTTP {status}) is missing the Content-Length header"))?;
  let body_start=boundary+4;
  if content_length>RPC_BODY_LIMIT{return Err(format!("Office server {server} response for '{channel}' (HTTP {status}) declares {content_length} body bytes, exceeding the 32 MB limit"))}
  if response.len()<body_start+content_length{return Err(format!("Office server {server} response for '{channel}' (HTTP {status}) is incomplete: expected {content_length} body bytes, received {}",response.len().saturating_sub(body_start)))}
  let payload:serde_json::Value=serde_json::from_slice(&response[body_start..body_start+content_length]).map_err(|error|format!("Office server {server} returned invalid JSON for '{channel}' (HTTP {status}): {error}"))?;
  if status==401{return Err(format!("OFFICE_AUTH_EXPIRED:{}",payload["error"].as_str().unwrap_or("Sign-in expired. Please sign in again.")))}
  if !(200..300).contains(&status){
    let detail=payload["error"].as_str().unwrap_or("the server did not include an error message");
    return Err(format!("Office server {server} rejected '{channel}' with HTTP {status}: {detail}"));
  }
  Ok((payload["value"].clone(),payload["token"].as_str().map(str::to_owned)))
}
fn sse_event_sequence(event:&str)->Option<u64>{
  event.lines().find_map(|line|line.strip_prefix("data:"))
    .and_then(|data|serde_json::from_str::<serde_json::Value>(data.trim()).ok())
    .and_then(|value|value["sequence"].as_u64())
}
fn remote_token_matches(app:&tauri::AppHandle,token:&str,generation:u64)->bool{
  let state=app.state::<RemoteAuthState>();
  state.event_generation.load(Ordering::SeqCst)==generation&&state.token.lock().ok().and_then(|value|value.clone()).as_deref()==Some(token)
}
fn mark_remote_stream_connected(app:&tauri::AppHandle,token:&str,generation:u64){
  let state=app.state::<RemoteAuthState>();
  if state.auth_required.load(Ordering::SeqCst)||!remote_token_matches(app,token,generation){return}
  let needs_update=state.sync.lock().map(|sync|sync.state!="connected"||!sync.connected||sync.using_cached_data||sync.last_error.is_some()).unwrap_or(false);
  if needs_update{
    update_remote_sync(app,|sync|{
      sync.state="connected".into();
      sync.connected=true;
      sync.last_synced_at=Some(now_ms());
      sync.last_error=None;
      sync.retry_in_ms=None;
      sync.using_cached_data=false;
    });
  }
}
fn remote_event_connection(app:&tauri::AppHandle,token:&str,generation:u64)->Result<bool,String>{
  let connection=connection_get(app.clone())?;
  let (mut stream,server)=open_office_connection(app,&connection,"Saved office device credential is unavailable. Import the device credential again.",Duration::from_secs(40))?;
  let request=format!("GET /events HTTP/1.1\r\nHost: {server}\r\naccept: text/event-stream\r\nauthorization: Bearer {token}\r\nconnection: keep-alive\r\n\r\n");
  stream.write_all(request.as_bytes()).map_err(|error|format!("Could not open the update stream to office server {server}: {}",error_chain(&error)))?;
  stream.flush().map_err(|error|format!("Could not flush the update stream request to office server {server}: {}",error_chain(&error)))?;
  let mut response=Vec::new();let mut chunk=[0u8;4096];
  let boundary=loop{
    let count=stream.read(&mut chunk).map_err(|error|format!("Could not read update stream headers from office server {server}: {}",error_chain(&error)))?;
    if count==0{return Err(format!("Office server {server} closed the update stream before sending response headers"))}
    response.extend_from_slice(&chunk[..count]);
    if response.len()>RPC_RESPONSE_HEADER_LIMIT{return Err(format!("Office server {server} update stream response headers exceed 64 KB"))}
    if let Some(index)=response.windows(4).position(|window|window==b"\r\n\r\n"){break index}
  };
  let header=String::from_utf8_lossy(&response[..boundary]);
  let status_line=header.lines().next().unwrap_or("").trim();
  let status=status_line.split_whitespace().nth(1).and_then(|value|value.parse::<u16>().ok()).ok_or_else(||format!("Office server {server} returned an invalid HTTP status line for the update stream: '{status_line}'"))?;
  if status==401{return Ok(true)}
  if status!=200{return Err(format!("Office server {server} update stream returned HTTP {status}"))}
  app.state::<RemoteAuthState>().auth_required.store(false,Ordering::SeqCst);
  update_remote_sync(app,|sync|{
    sync.state="connected".into();
    sync.connected=true;
    sync.last_error=None;
    sync.retry_in_ms=None;
    sync.using_cached_data=false;
  });
  let mut buffer=String::from_utf8_lossy(&response[boundary+4..]).into_owned();
  loop{
    while let Some(end)=buffer.find("\n\n") {
      let event=buffer[..end].to_owned();buffer.drain(..end+2);
      if event.lines().any(|line|line=="event: ready"||line=="event: changed"){
        let state=app.state::<RemoteAuthState>();
        if !state.auth_required.load(Ordering::SeqCst)&&remote_token_matches(app,token,generation){
          let sequence=sse_event_sequence(&event);
          update_remote_sync(app,|sync|{
            sync.state="connected".into();
            sync.connected=true;
            sync.last_synced_at=Some(now_ms());
            sync.last_error=None;
            sync.retry_in_ms=None;
            sync.using_cached_data=false;
            if sequence.is_some(){sync.revision=sequence;}
          });
          let _=app.emit("sync:data-changed",());
        }
      }else if event.lines().any(|line|line.starts_with(": keep-alive")){
        mark_remote_stream_connected(app,token,generation);
      }
    }
    let count=stream.read(&mut chunk).map_err(|error|format!("Could not read update event from office server {server}: {}",error_chain(&error)))?;
    if count==0{return Ok(false)}
    buffer.push_str(&String::from_utf8_lossy(&chunk[..count]));
    if buffer.len()>16_384{return Err(format!("Office server {server} update event exceeds 16 KB"))}
  }
}
fn remote_event_loop(app:tauri::AppHandle,token:String,generation:u64){
  let mut delay=Duration::from_secs(1);
  loop{
    let state=app.state::<RemoteAuthState>();
    if state.event_generation.load(Ordering::SeqCst)!=generation||state.token.lock().ok().and_then(|value|value.clone()).as_deref()!=Some(&token){return}
    drop(state);
    match remote_event_connection(&app,&token,generation){
      Ok(true)=>{
        let state=app.state::<RemoteAuthState>();
        let current=state.token.lock().ok();
        if let Some(mut current)=current{
          if current.as_deref()==Some(&token)&&state.event_generation.load(Ordering::SeqCst)==generation{
            *current=None;
            state.event_generation.fetch_add(1,Ordering::SeqCst);
            state.auth_required.store(true,Ordering::SeqCst);
            let retained=state.session.lock().ok().and_then(|value|value.clone());
            if let Some(session)=retained{let _=save_remote_session(&app,None,&session);}
            update_remote_sync(&app,|sync|{
              sync.state="auth_required".into();
              sync.connected=false;
              sync.last_error=Some("Sign-in expired on the office server. Sign out and sign in again to resume live sync.".into());
              sync.retry_in_ms=None;
              sync.using_cached_data=true;
            });
          }
        }
        return
      },
      Ok(false)=>{
        if !remote_token_matches(&app,&token,generation){return}
        delay=Duration::from_secs(1);
        update_remote_sync(&app,|sync|{
          sync.state="reconnecting".into();
          sync.connected=false;
          sync.last_error=Some("Office update connection closed; reconnecting".into());
          sync.retry_in_ms=Some(delay.as_millis() as u64);
        });
      },
      Err(error)=>{
        if !remote_token_matches(&app,&token,generation){return}
        let was_connected=app.state::<RemoteAuthState>().sync.lock().map(|sync|sync.connected).unwrap_or(false);
        if was_connected{delay=Duration::from_secs(1);}else{delay=std::cmp::min(delay.saturating_mul(2),Duration::from_secs(30));}
        update_remote_sync(&app,|sync|{
          sync.state="reconnecting".into();
          sync.connected=false;
          sync.last_error=Some(error);
          sync.retry_in_ms=Some(delay.as_millis() as u64);
        });
      },
    }
    let sleep_until=std::time::Instant::now()+delay;
    while std::time::Instant::now()<sleep_until{let state=app.state::<RemoteAuthState>();if state.event_generation.load(Ordering::SeqCst)!=generation||state.token.lock().ok().and_then(|value|value.clone()).as_deref()!=Some(&token){return}drop(state);thread::sleep(Duration::from_millis(200));}
  }
}
fn remote_response_clears_token(channel:&str,request_token:Option<&str>,stored_token:Option<&str>,_value:&serde_json::Value)->bool{
  request_token.is_some()&&request_token==stored_token&&channel=="auth:logout"
}
fn retained_remote_session(app:&tauri::AppHandle)->Option<OfficeSession>{
  app.state::<RemoteAuthState>().session.lock().ok().and_then(|value|value.clone())
}
fn mark_remote_auth_required(app:&tauri::AppHandle,message:&str){
  let state=app.state::<RemoteAuthState>();
  state.auth_required.store(true,Ordering::SeqCst);
  let retained=state.session.lock().ok().and_then(|value|value.clone());
  if let Some(session)=retained{let _=save_remote_session(app,None,&session);}
  update_remote_sync(app,|sync|{
    sync.state="auth_required".into();
    sync.connected=false;
    sync.last_error=Some(message.to_owned());
    sync.retry_in_ms=None;
    sync.using_cached_data=true;
  });
}
fn claim_remote_offline_probe(state:&RemoteAuthState)->bool{
  let now=now_ms();
  let previous=state.last_probe_ms.load(Ordering::SeqCst);
  if now.saturating_sub(previous)<2_000{return false}
  state.last_probe_ms.compare_exchange(previous,now,Ordering::SeqCst,Ordering::SeqCst).is_ok()
}
fn mark_remote_cached_offline(app:&tauri::AppHandle,error:&str,cached_at:u64,message:Option<&str>){
  let auth_required=app.state::<RemoteAuthState>().auth_required.load(Ordering::SeqCst);
  update_remote_sync(app,|sync|{
    sync.state=if auth_required{"auth_required".into()}else{"offline".into()};
    sync.connected=false;
    sync.using_cached_data=true;
    if cached_at>0{sync.last_synced_at=Some(cached_at);}
    sync.last_error=Some(message.unwrap_or(error).to_owned());
    sync.retry_in_ms=None;
  });
}
#[tauri::command(rename="connection:invoke-remote")]
async fn connection_invoke_remote(app:tauri::AppHandle,request:RemoteRpcInput,remote:tauri::State<'_,RemoteAuthState>)->Result<serde_json::Value,String>{
  ensure_remote_session_loaded(&app);
  let request_channel=request.channel.clone();
  let request_args=request.args.clone();
  if request_channel=="auth:logout"{
    let token=remote.token.lock().map_err(|e|e.to_string())?.clone();
    let app_for_request=app.clone();
    let logout_args=request_args.clone();
    let result=tauri::async_runtime::spawn_blocking(move||remote_rpc_request(&app_for_request,RemoteRpcInput{channel:"auth:logout".into(),args:logout_args},token)).await.map_err(|e|e.to_string())?;
    if let Err(error)=&result{
      if !error.starts_with("OFFICE_AUTH_EXPIRED:")&&!remote_error_is_transport(error){return Err(error.clone());}
    }
    if let Ok(mut stored)=remote.token.lock(){*stored=None;}
    if let Ok(mut saved)=remote.session.lock(){*saved=None;}
    remote.auth_required.store(false,Ordering::SeqCst);
    remote.event_generation.fetch_add(1,Ordering::SeqCst);
    clear_remote_session(&app);
    clear_remote_cache(&app);
    update_remote_sync(&app,|sync|{*sync=RemoteSyncStatus{state:"signed_out".into(),..RemoteSyncStatus::default()};});
    return Ok(serde_json::Value::Null);
  }
  let auth_required=remote.auth_required.load(Ordering::SeqCst);
  if request_channel!="auth:status"{
    if auth_required{
      if let Some((value,cached_at))=remote_cached_value(&app,&request_channel,&request_args){
        mark_remote_cached_offline(&app,"Sign-in expired on the office server. Sign out and sign in again to resume live sync.",cached_at,None);
        return Ok(value);
      }
      return Err("Sign-in expired on the office server. Sign out and sign in again to resume live sync.".into());
    }
    let offline=remote.sync.lock().map(|status|status.state=="offline"&&status.using_cached_data).unwrap_or(false);
    if offline&&!claim_remote_offline_probe(remote.inner()){
      if is_cacheable_channel(&request_channel){
        if let Some((value,_))=remote_cached_value(&app,&request_channel,&request_args){return Ok(value);}
      }
      let detail=remote.sync.lock().ok().and_then(|status|status.last_error.clone()).unwrap_or_else(||"Office server unavailable".to_owned());
      return Err(format!("Office server unavailable; changes cannot be saved while offline. {detail}"));
    }
  }
  let request_token=remote.token.lock().map_err(|e|e.to_string())?.clone();
  let token=request_token.clone();
  let app_for_request=app.clone();
  let channel_for_request=request_channel.clone();
  let args_for_request=request_args.clone();
  let result=tauri::async_runtime::spawn_blocking(move||remote_rpc_request(&app_for_request,RemoteRpcInput{channel:channel_for_request,args:args_for_request},token)).await.map_err(|e|e.to_string())?;
  match result {
    Ok((mut value,issued_token))=>{
      let mut stored=remote.token.lock().map_err(|e|e.to_string())?;
      if request_channel=="auth:login"||request_channel=="auth:setup"{
        let session=serde_json::from_value::<OfficeSession>(value.clone()).map_err(|e|format!("Office server returned an invalid sign-in session: {e}"))?;
        *stored=issued_token.clone();
        if let Ok(mut saved)=remote.session.lock(){*saved=Some(session.clone());}
        remote.auth_required.store(false,Ordering::SeqCst);
        remote.loaded.store(true,Ordering::SeqCst);
        if let Some(token)=issued_token.as_ref(){save_remote_session(&app,Some(token),&session);}
        let generation=remote.event_generation.fetch_add(1,Ordering::SeqCst)+1;
        if let Some(token)=issued_token{let app=app.clone();let _=thread::Builder::new().name("tradeledger-office-events".into()).spawn(move||remote_event_loop(app,token,generation));}
        drop(stored);
        update_remote_sync(&app,|sync|{
          sync.state="connecting".into();
          sync.connected=false;
          sync.last_error=None;
          sync.retry_in_ms=None;
          sync.last_synced_at=Some(now_ms());
          sync.using_cached_data=false;
        });
        return Ok(value);
      }
      let mut signed_out=false;
      let mut active_session:Option<OfficeSession>=None;
      if request_channel=="auth:status"{
        if value["session"].is_null(){
          if let Some(session)=retained_remote_session(&app){
            if request_token==*stored{
              *stored=None;
              remote.event_generation.fetch_add(1,Ordering::SeqCst);
            }
            value["session"]=serde_json::to_value(&session).map_err(|e|e.to_string())?;
            mark_remote_auth_required(&app,"Sign-in expired on the office server. Sign out and sign in again to resume live sync.");
            save_remote_cache(&app,&session.username,&request_channel,&request_args,&value);
            return Ok(value);
          }else if remote_response_clears_token(&request_channel,request_token.as_deref(),stored.as_deref(),&value){
            *stored=None;remote.event_generation.fetch_add(1,Ordering::SeqCst);signed_out=true;
          }
        }else if let Ok(session)=serde_json::from_value::<OfficeSession>(value["session"].clone()){
          let previous_session=remote.session.lock().map_err(|e|e.to_string())?.clone();
          let session_changed=previous_session.as_ref()!=Some(&session)||issued_token.is_some();
          if session_changed{
            if let Ok(mut saved)=remote.session.lock(){*saved=Some(session.clone());}
            if let Some(token)=issued_token.as_ref(){*stored=Some(token.clone());}
            let current_token=stored.clone();
            if current_token.is_some(){save_remote_session(&app,current_token.as_deref(),&session);}
          }
          remote.auth_required.store(false,Ordering::SeqCst);
          if let Some(token)=issued_token.as_ref(){*stored=Some(token.clone());}
          active_session=Some(session);
        }
      }
      if let Some(session)=active_session.as_ref(){
        save_remote_cache(&app,&session.username,&request_channel,&request_args,&value);
      } else if let Some(session)=retained_remote_session(&app){
        save_remote_cache(&app,&session.username,&request_channel,&request_args,&value);
      }
      if signed_out {
        drop(stored);
        update_remote_sync(&app,|sync|{
          sync.state="signed_out".into();
          sync.connected=false;
          sync.last_error=None;
          sync.retry_in_ms=None;
          sync.using_cached_data=false;
        });
      } else {
        let _=remote_response_clears_token(&request_channel,request_token.as_deref(),stored.as_deref(),&value);
        drop(stored);
        let had_error=if let Ok(mut sync)=remote.sync.lock(){
          let had=sync.last_error.is_some()||sync.using_cached_data;
          sync.last_synced_at=Some(now_ms());
          sync.last_error=None;
          sync.using_cached_data=false;
          if sync.state=="offline"{sync.state="connecting".into();}
          had
        }else{false};
        if had_error{emit_sync_status(&app);}
      }
      Ok(value)
    },
    Err(error) if error.starts_with("OFFICE_AUTH_EXPIRED:")=>{
      let message=error.trim_start_matches("OFFICE_AUTH_EXPIRED:").to_owned();
      let mut stored=remote.token.lock().map_err(|e|e.to_string())?;
      let expired=if request_token.is_some()&&request_token==*stored{*stored=None;remote.event_generation.fetch_add(1,Ordering::SeqCst);true}else{false};
      if expired {
        let has_session=retained_remote_session(&app).is_some();
        if has_session{
          mark_remote_auth_required(&app,&message);
          if is_cacheable_channel(&request_channel){
            if let Some((value,cached_at))=remote_cached_value(&app,&request_channel,&request_args){
              mark_remote_cached_offline(&app,&message,cached_at,None);
              return Ok(value);
            }
          }
        }else{
          update_remote_sync(&app,|sync|{
            sync.state="signed_out".into();
            sync.connected=false;
            sync.last_error=Some(message.clone());
            sync.retry_in_ms=None;
            sync.using_cached_data=false;
          });
        }
      }
      drop(stored);
      Err(message)
    },
    Err(error)=>{
      if remote_error_is_transport(&error)&&is_cacheable_channel(&request_channel){
        if let Some((value,cached_at))=remote_cached_value(&app,&request_channel,&request_args){
          mark_remote_cached_offline(&app,&error,cached_at,None);
          return Ok(value);
        }
        if request_channel=="auth:status"{
          if let Some(session)=retained_remote_session(&app){
            let value=serde_json::json!({
              "hasUsers":true,
              "hasCompanyProfile":true,
              "hasAdminToolsPassword":true,
              "adminToolsUnlockedUntil":null,
              "companyProfile":null,
              "session":session,
            });
            let message=if remote.auth_required.load(Ordering::SeqCst){
              "Sign-in expired on the office server. Sign out and sign in again to resume live sync."
            }else{&error};
            mark_remote_cached_offline(&app,&error,0,Some(message));
            return Ok(value);
          }
        }
      }
      update_remote_sync(&app,|sync|{sync.last_error=Some(error.clone());sync.connected=false;});
      Err(error)
    },
  }
}
fn require_server_admin(state: &AuthState, unlocked: bool) -> Result<(), String> {
  let data = state.0.lock().map_err(|e| e.to_string())?;
  let session = data.session.as_ref().ok_or("Please sign in to continue")?;
  if !session.is_administrator { return Err("Only an administrator can manage the office server".into()); }
  if unlocked && data.admin_unlocks.get(&session.username).copied().unwrap_or(0) <= now_ms() { return Err("Unlock Database Tools with the separate admin-tools password first".into()); }
  Ok(())
}
fn local_ipv4_addresses() -> Vec<String> {
  let mut hosts = Vec::new();
  #[cfg(not(target_os = "windows"))]
  if let Ok(output) = std::process::Command::new("hostname").arg("-I").output() {
    if output.status.success() {
      if let Ok(value) = String::from_utf8(output.stdout) {
        for text in value.split_whitespace() {
          if let Ok(ip) = text.parse::<std::net::Ipv4Addr>() {
            if !ip.is_loopback() && !ip.is_link_local() && !hosts.contains(&ip.to_string()) {
              hosts.push(ip.to_string());
            }
          }
        }
      }
    }
  }
  for target in ["8.8.8.8:80", "1.1.1.1:80"] {
    if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
      if socket.connect(target).is_ok() {
        if let Ok(local) = socket.local_addr() {
          if let std::net::IpAddr::V4(ip) = local.ip() {
            let text = ip.to_string();
            if !ip.is_loopback() && !ip.is_link_local() && !hosts.contains(&text) {
              hosts.push(text);
            }
          }
        }
      }
    }
  }
  hosts
}
fn rpc_certificate_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
  let directory = app.path().app_data_dir().map_err(|e| e.to_string())?.join("office-server");
  std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
  Ok((directory.join("server-key.pem"), directory.join("server-cert.pem")))
}
fn start_rpc_server(app: &tauri::AppHandle, _db: Arc<Mutex<Connection>>) -> Result<OfficeServerInfo, String> {
  let (key_path, cert_path) = rpc_certificate_paths(app)?;
  if !key_path.exists() || !cert_path.exists() {
    let key = PKey::from_rsa(Rsa::generate(2048).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut name = X509NameBuilder::new().map_err(|e| e.to_string())?; name.append_entry_by_text("CN", "TradeLedger Office").map_err(|e| e.to_string())?;
    let name = name.build(); let mut builder = X509::builder().map_err(|e| e.to_string())?;
    builder.set_version(2).map_err(|e| e.to_string())?; builder.set_subject_name(&name).map_err(|e| e.to_string())?; builder.set_issuer_name(&name).map_err(|e| e.to_string())?; builder.set_pubkey(&key).map_err(|e| e.to_string())?;
    let before = Asn1Time::days_from_now(0).map_err(|e| e.to_string())?; let after = Asn1Time::days_from_now(1825).map_err(|e| e.to_string())?;
    builder.set_not_before(&before).map_err(|e| e.to_string())?; builder.set_not_after(&after).map_err(|e| e.to_string())?;
    let mut constraints = BasicConstraints::new(); constraints.critical(); builder.append_extension(constraints.build().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    builder.sign(&key, MessageDigest::sha256()).map_err(|e| e.to_string())?;
    std::fs::write(&key_path, key.private_key_to_pem_pkcs8().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::write(&cert_path, builder.build().to_pem().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
  }
  let cert = X509::from_pem(&std::fs::read(&cert_path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
  let digest = openssl::sha::sha256(&cert.to_der().map_err(|e| e.to_string())?);
  let fingerprint = digest.iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":");
  let hosts = local_ipv4_addresses();
  Ok(OfficeServerInfo { urls: hosts.into_iter().map(|host| format!("https://{host}:48391")).collect(), fingerprint, port: 48391 })
}
fn rpc_tls_acceptor(app: &tauri::AppHandle, ca: &X509) -> Result<SslAcceptor, String> {
  let (key, cert) = rpc_certificate_paths(app)?; let mut builder = SslAcceptor::mozilla_intermediate(SslMethod::tls()).map_err(|e| e.to_string())?;
  builder.set_private_key_file(key, SslFiletype::PEM).map_err(|e| e.to_string())?; builder.set_certificate_file(cert, SslFiletype::PEM).map_err(|e| e.to_string())?;
  builder.cert_store_mut().add_cert(ca.clone()).map_err(|e| e.to_string())?;
  builder.set_verify(SslVerifyMode::PEER | SslVerifyMode::FAIL_IF_NO_PEER_CERT);
  Ok(builder.build())
}
fn rpc_broadcast(events:&OfficeRpcEventState){if let Ok(mut listeners)=events.0.listeners.lock(){listeners.retain(|_,listener|listener.send(()).is_ok());}}
fn rpc_publish_change(app:&tauri::AppHandle,events:&OfficeRpcEventState,channel:&str){
  events.0.revision.fetch_add(1,Ordering::SeqCst);
  events.0.last_change_at.store(now_ms(),Ordering::SeqCst);
  if let Ok(mut last)=events.0.last_change_channel.lock(){*last=Some(channel.to_owned());}
  rpc_broadcast(events);
  let _=app.emit("sync:data-changed",());
  emit_sync_status(app);
}
fn rpc_accept_loop(listener: TcpListener, tls: SslAcceptor, db: Arc<Mutex<Connection>>, stop: Arc<AtomicBool>, app: tauri::AppHandle, events:OfficeRpcEventState) {
  let sessions = Arc::new(Mutex::new(HashMap::<String, (OfficeSession, String, u64)>::new()));
  let admin_unlocks=Arc::new(RpcAdminUnlockState::default());
  let tls = Arc::new(tls);
  while !stop.load(Ordering::SeqCst) {
    match listener.accept() {
      Ok((stream, _)) => {
        let _=stream.set_read_timeout(Some(Duration::from_secs(15)));
        let _=stream.set_write_timeout(Some(Duration::from_secs(15)));
        let _=stream.set_nodelay(true);
        let sessions = sessions.clone(); let db = db.clone(); let tls = tls.clone(); let app = app.clone(); let events=events.clone();let admin_unlocks=admin_unlocks.clone();
        let _ = thread::Builder::new().name("tradeledger-rpc-client".into()).spawn(move || { if let Ok(mut ssl) = tls.accept(stream) { serve_rpc_request(&mut ssl, &db, &sessions, &app, &events,&admin_unlocks); } });
      },
      Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(50)),
      Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
      Err(_) => thread::sleep(Duration::from_millis(100)),
    }
  }
  sessions.lock().ok().map(|mut s| s.clear());
}
fn serve_rpc_request(stream: &mut openssl::ssl::SslStream<TcpStream>, db: &Arc<Mutex<Connection>>, sessions: &Arc<Mutex<HashMap<String, (OfficeSession, String, u64)>>>, app: &tauri::AppHandle, events:&OfficeRpcEventState,admin_unlocks:&Arc<RpcAdminUnlockState>) {
  let _ = stream.get_ref().set_read_timeout(Some(Duration::from_secs(15)));
  let mut bytes = Vec::new(); let mut chunk = [0u8; 4096]; let mut end = None; let mut length = 0usize;
  loop { let Ok(n) = stream.read(&mut chunk) else { return }; if n == 0 { return }; bytes.extend_from_slice(&chunk[..n]);
    if end.is_none() { end = bytes.windows(4).position(|w| w == b"\r\n\r\n").map(|p| p + 4); if let Some(pos) = end { let header = String::from_utf8_lossy(&bytes[..pos]).to_ascii_lowercase(); length = header.lines().find_map(|line| line.strip_prefix("content-length:").and_then(|v| v.trim().parse().ok())).unwrap_or(0); if length > RPC_BODY_LIMIT { return rpc_send(stream, 413, serde_json::json!({"error":"Request is too large"})); } } }
    if let Some(pos) = end { if bytes.len() >= pos + length { break; } }
  }
  let pos = end.unwrap_or(0); let header = String::from_utf8_lossy(&bytes[..pos]); let request = header.lines().next().unwrap_or("");
  let event_request=request.starts_with("GET /events ");
  if !event_request&&!request.starts_with("POST /rpc ") { return rpc_send(stream, 404, serde_json::json!({"error":"Not found"})); }
  let (channel,args)=if event_request {(String::new(),Vec::new())}else{
    let parsed = serde_json::from_slice::<serde_json::Value>(&bytes[pos..pos + length]); let Ok(input) = parsed else { return rpc_send(stream, 400, serde_json::json!({"error":"Invalid RPC request"})); };
    let channel=input["channel"].as_str().unwrap_or("").to_owned();let args=input["args"].as_array().cloned().unwrap_or_default();
    if channel.len()>100||input["args"].as_array().is_none(){return rpc_send(stream,400,serde_json::json!({"error":"Invalid RPC request"}));}(channel,args)
  };
  let peer = stream.ssl().peer_certificate().and_then(|c| c.to_der().ok()); let Some(peer) = peer else { return rpc_send(stream, 401, serde_json::json!({"error":"An authorized device certificate is required"})); };
  let fp = openssl::sha::sha256(&peer).iter().map(|b| format!("{b:02x}")).collect::<String>();
  let device: Option<(String,String,String)> = db.lock().ok().and_then(|conn| conn.query_row("SELECT device_id,username,name FROM authorized_devices WHERE lower(replace(certificate_fingerprint,':',''))=?1 AND revoked_at=''", [&fp], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().ok().flatten());
  let Some((device_id, device_username, _)) = device else { return rpc_send(stream, 401, serde_json::json!({"error":"This device certificate is revoked or is not registered with the office."})); };
  let bearer = bearer_token(&header);
  if event_request{return serve_rpc_events(stream,bearer,db,sessions,events,app,&device_id,&device_username,&fp)}
  if channel == "auth:login" { let value=args.first().cloned().unwrap_or_default(); let username=value["username"].as_str().unwrap_or(""); let password=value["password"].as_str().unwrap_or(""); if username != device_username { return rpc_send(stream,401,serde_json::json!({"error":"This device is authorized for a different user account"})); }
    let result = (|| -> Result<OfficeSession,String> { let conn=db.lock().map_err(|e|e.to_string())?; let (user,hash,permissions,admin):(String,String,String,i64)=conn.query_row("SELECT username,password_hash,permissions,is_admin FROM users WHERE username=?1",[username],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(|_|"User name or password is incorrect")?; if !verify_password(password,&hash) { return Err("User name or password is incorrect".into()); } conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'LOGIN',?1)",[&user]).map_err(|e|e.to_string())?; Ok(OfficeSession{username:user,permissions:normalize_permissions(permissions),is_administrator:admin!=0}) })();
    return match result { Ok(session)=>{ let token=hex::encode(rand::random::<[u8;32]>()); if let Ok(mut map)=sessions.lock(){map.insert(token.clone(),(session.clone(),device_id,now_ms()+28_800_000));} rpc_send(stream,200,serde_json::json!({"value":session,"token":token})) },Err(e)=>rpc_send(stream,400,serde_json::json!({"error":e})) };
  }
  let session = bearer.as_ref().and_then(|token|sessions.lock().ok().and_then(|map| map.get(token).cloned().filter(|(s,d,expires)| *expires > now_ms() && d == &device_id && s.username == device_username)));
  if channel == "auth:status" {
    let active_session=session.as_ref().and_then(|(current,_,_)|rpc_refresh_session(db,current.clone()));
    if let (Some(token),Some(active),Some((_,saved_device,_)))=(bearer.as_ref(),active_session.as_ref(),session.as_ref()){if let Ok(mut map)=sessions.lock(){map.insert(token.clone(),(active.clone(),saved_device.clone(),now_ms()+28_800_000));}}else if let Some(token)=bearer.as_ref(){if session.is_some(){if let Ok(mut map)=sessions.lock(){map.remove(token);}}}
    let (has_users,has_company,has_admin_tools_password)=match db.lock(){Ok(conn)=>(
      conn.query_row("SELECT EXISTS(SELECT 1 FROM users)",[],|r|r.get::<_,bool>(0)).unwrap_or(false),
      conn.query_row("SELECT EXISTS(SELECT 1 FROM company_profile WHERE id=1 AND name!='')",[],|r|r.get::<_,bool>(0)).unwrap_or(false),
      conn.query_row("SELECT admin_tools_password_hash!='' FROM app_security WHERE id=1",[],|r|r.get::<_,bool>(0)).unwrap_or(false),
    ),Err(_)=>(false,false,false)};
    return rpc_send(stream,200,serde_json::json!({"value":{"hasUsers":has_users,"hasCompanyProfile":has_company,"hasAdminToolsPassword":has_admin_tools_password,"adminToolsUnlockedUntil":null,"companyProfile":null,"session":active_session}}));
  }
  let Some(token)=bearer else { return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."})); };
  let Some((current,session_device,_))=session else { return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."})); };
  let Some(session)=rpc_refresh_session(db,current) else { if let Ok(mut map)=sessions.lock(){map.remove(&token);} return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."})); };
  let permission = rpc_permission(&channel, &args, db); if permission.is_none() { return rpc_send(stream,404,serde_json::json!({"error":"Unsupported operation"})); }
  if rpc_admin_only(&channel) && !session.is_administrator { return rpc_send(stream,403,serde_json::json!({"error":"Only an administrator can perform this action"})); }
  if rpc_admin_unlock_required(&channel)&&!rpc_admin_is_unlocked(admin_unlocks,&session.username){return rpc_send(stream,403,serde_json::json!({"error":"Unlock Database Tools with the separate admin-tools password first"}));}
  if let Some(required)=permission { if !required.is_empty() && !session.permissions.iter().any(|p| required.contains(&p.as_str())) { return rpc_send(stream,403,serde_json::json!({"error":"Your account does not have permission for this operation"})); } }
  if let Ok(mut map)=sessions.lock(){map.insert(token.clone(),(session.clone(),session_device,now_ms()+28_800_000));}
  let result = rpc_dispatch(&channel, &args, &session, db,admin_unlocks,app);
  match result { Ok(value)=>{if matches!(channel.as_str(),"company:save"|"users:save"|"users:remove"|"devices:create"|"devices:revoke"|"presets:save"|"presets:remove"|"dashboard:preferences:save"|"security:configure-admin-tools-password"|"accounts:save"|"accounts:remove"|"items:save"|"items:remove"|"items:attribute:add"|"items:brand:usage"|"items:brand:rename"|"items:brand:delete"|"items:category:save"|"items:category:rename"|"items:category:delete"|"items:unit:rename"|"items:unit:delete"|"challans:post"|"challans:update"|"challans:remove"|"cheques:save"|"cheques:remove"|"vouchers:save"|"vouchers:remove"|"stock:opening:add"|"stock:opening:update"|"stock:opening:remove"|"stock:transfer"|"stock:transfer:update"|"stock:transfer:remove"|"locations:save"|"locations:remove"|"pendingGoods:save"|"pendingGoods:remove"){rpc_publish_change(app,events,&channel);}if channel=="auth:logout"{if let Ok(mut map)=sessions.lock(){map.remove(&token);}}rpc_send(stream,200,serde_json::json!({"value":value}));}, Err(error)=>rpc_send(stream,400,serde_json::json!({"error":error})) }
}
fn rpc_device_registered(db:&Arc<Mutex<Connection>>,device_id:&str,fingerprint:&str)->bool{let normalized=fingerprint.chars().filter(|c|*c!=':').collect::<String>().to_ascii_lowercase();let Ok(conn)=db.lock() else{return false};conn.query_row("SELECT EXISTS(SELECT 1 FROM authorized_devices WHERE device_id=?1 AND lower(replace(certificate_fingerprint,':',''))=?2 AND COALESCE(revoked_at,'')='')",[device_id,normalized.as_str()],|r|r.get::<_,i64>(0)).map(|value|value!=0).unwrap_or(false)}
fn rpc_refresh_session(db:&Arc<Mutex<Connection>>,mut session:OfficeSession)->Option<OfficeSession>{let refreshed=db.lock().ok()?.query_row("SELECT permissions,is_admin FROM users WHERE username=?1",[&session.username],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?))).optional().ok().flatten()?;session.permissions=normalize_permissions(refreshed.0);session.is_administrator=refreshed.1!=0;Some(session)}
fn serve_rpc_events(stream:&mut openssl::ssl::SslStream<TcpStream>,bearer:Option<String>,db:&Arc<Mutex<Connection>>,sessions:&Arc<Mutex<HashMap<String,(OfficeSession,String,u64)>>>,events:&OfficeRpcEventState,app:&tauri::AppHandle,device_id:&str,device_username:&str,fingerprint:&str){
  let Some(token)=bearer else{return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."}))};
  let current=sessions.lock().ok().and_then(|map|map.get(&token).cloned().filter(|(session,id,expires)|*expires>now_ms()&&id==device_id&&session.username==device_username));
  let Some((session,_,_))=current else{return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."}))};
  let Some(session)=rpc_refresh_session(db,session) else{return rpc_send(stream,401,serde_json::json!({"error":"Sign-in expired. Please sign in again."}))};
  let registered=rpc_device_registered(db,device_id,fingerprint);
  if !registered{return rpc_send(stream,401,serde_json::json!({"error":"This device certificate is revoked or is not registered with the office."}))}
  let (sender,receiver)=std::sync::mpsc::channel();
  let listener_id=events.0.next_id.fetch_add(1,Ordering::SeqCst);
  if let Ok(mut listeners)=events.0.listeners.lock(){if listeners.len()>=256{return rpc_send(stream,503,serde_json::json!({"error":"Too many office update connections"}))}listeners.insert(listener_id,sender);}else{return rpc_send(stream,503,serde_json::json!({"error":"Office update service is unavailable"}))}
  if let Ok(mut map)=sessions.lock(){map.insert(token.clone(),(session,device_id.to_owned(),now_ms()+28_800_000));}
  emit_sync_status(app);
  let revision=events.0.revision.load(Ordering::SeqCst);
  let headers=format!("HTTP/1.1 200 OK\r\ncontent-type: text/event-stream; charset=utf-8\r\ncache-control: no-cache, no-transform\r\nconnection: keep-alive\r\nx-accel-buffering: no\r\nx-content-type-options: nosniff\r\n\r\nretry: 3000\nevent: ready\ndata: {{\"sequence\":{revision}}}\n\n");
  if stream.write_all(headers.as_bytes()).and_then(|_|stream.flush()).is_err(){if let Ok(mut listeners)=events.0.listeners.lock(){listeners.remove(&listener_id);}emit_sync_status(app);return}
  let _=stream.get_ref().set_write_timeout(Some(Duration::from_secs(15)));
  loop{
    match receiver.recv_timeout(Duration::from_secs(15)){
      Ok(())=>{let sequence=events.0.revision.load(Ordering::SeqCst);if stream.write_all(format!("event: changed\ndata: {{\"sequence\":{sequence}}}\n\n").as_bytes()).and_then(|_|stream.flush()).is_err(){break}},
      Err(std::sync::mpsc::RecvTimeoutError::Disconnected)=>break,
      Err(std::sync::mpsc::RecvTimeoutError::Timeout)=>{
        let live=sessions.lock().ok().and_then(|map|map.get(&token).cloned().filter(|(s,id,expires)|*expires>now_ms()&&id==device_id&&s.username==device_username));
        let Some((current,_,_))=live else{break};
        let still_registered=rpc_device_registered(db,device_id,fingerprint);
        if !still_registered{if let Ok(mut map)=sessions.lock(){map.remove(&token);}break}
        let Some(refreshed)=rpc_refresh_session(db,current) else{if let Ok(mut map)=sessions.lock(){map.remove(&token);}break};
        if let Ok(mut map)=sessions.lock(){map.insert(token.clone(),(refreshed,device_id.to_owned(),now_ms()+28_800_000));}
        if stream.write_all(b": keep-alive\n\n").and_then(|_|stream.flush()).is_err(){break}
      }
    }
  }
  if let Ok(mut listeners)=events.0.listeners.lock(){listeners.remove(&listener_id);}
  emit_sync_status(app);
}
fn rpc_admin_only(channel:&str)->bool{channel=="company:save"||channel.starts_with("security:")||channel.starts_with("users:")||channel.starts_with("devices:")||channel.starts_with("presets:")||channel.starts_with("server:")}
fn rpc_admin_unlock_required(channel:&str)->bool{channel.starts_with("users:")||channel.starts_with("devices:")||channel.starts_with("presets:")||channel.starts_with("server:")||channel=="security:configure-admin-tools-password"}
fn rpc_admin_is_unlocked(state:&RpcAdminUnlockState,username:&str)->bool{state.0.lock().ok().and_then(|map|map.get(username).map(|(expires,_,_)|*expires>now_ms())).unwrap_or(false)}
fn rpc_unlock_admin_tools(state:&RpcAdminUnlockState,db:&Arc<Mutex<Connection>>,username:&str,password:&str)->Result<serde_json::Value,String>{let now=now_ms();{let map=state.0.lock().map_err(|e|e.to_string())?;if map.get(username).is_some_and(|(_,_,locked_until)|*locked_until>now){return Err("Too many incorrect admin-tools passwords. Wait 5 minutes and try again.".into());}}let hash=db.lock().map_err(|e|e.to_string())?.query_row("SELECT admin_tools_password_hash FROM app_security WHERE id=1",[],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;if hash.is_empty()||!verify_password(password,&hash){let mut map=state.0.lock().map_err(|e|e.to_string())?;let entry=map.entry(username.to_owned()).or_insert((0,0,0));entry.1+=1;if entry.1>=5{entry.2=now+300_000;}return Err(if entry.2>now{"Too many incorrect admin-tools passwords. Wait 5 minutes and try again."}else{"Admin-tools password is incorrect"}.into());}let expires=now+600_000;state.0.lock().map_err(|e|e.to_string())?.insert(username.to_owned(),(expires,0,0));Ok(serde_json::json!({"expiresAt":expires}))}
fn rpc_permission(channel: &str, args: &[serde_json::Value], db: &Arc<Mutex<Connection>>) -> Option<Vec<&'static str>> { Some(match channel {
  "reports:run"|"reports:authorize-export"=>vec!["Reports"],
  "security:unlock"|"security:lock-admin-tools"|"security:configure-admin-tools-password"|"server:start"|"server:stop"|"server:status"|"server:get-autostart"|"server:set-autostart"=>vec![],
  "database:backup"|"database:backup-directory"|"database:verify"=>vec!["Database Tools"],
  "users:list"|"users:save"|"users:remove"|"devices:list"|"devices:create"|"devices:revoke"|"presets:list"|"presets:save"|"presets:remove"=>vec!["User Rights"],
  "accounts:list"=>vec!["Chart of Accounts","Purchase Challans","Sale Challans","Cheque Register","Cheque Detail","Journal Voucher","Payment / Receipt","Payment / Receipt (view only)","Reports"],
  "audit:dependencies"=>vec!["Audit Log"],
  "auth:logout"=>vec![],
  "dashboard:get"=>vec!["Overview"],
  "dashboard:preferences:get"|"dashboard:preferences:save"=>vec!["Overview"],
  "company:get"|"company:logo"=>vec!["Company Profile","Purchase Challans","Sale Challans","Journal Voucher","Payment / Receipt","Payment / Receipt (view only)","Reports"],
  "ids:next"=>match args.first().and_then(|v|v.as_str()).unwrap_or("") { "account"=>vec!["Chart of Accounts"],"item"=>vec!["Items"],"purchaseChallan"=>vec!["Purchase Challans"],"saleChallan"=>vec!["Sale Challans"],"cheque"=>vec!["Cheque Register","Cheque Detail","Journal Voucher"],"transfer"=>vec!["Transfer"],"voucher"=>vec!["Journal Voucher","Payment / Receipt"],_=>return None },
  "items:list"=>vec!["Items","Purchase Challans","Sale Challans","Reports"],
  "challans:list"=>match args.first().and_then(|v|v.as_str()){Some("SALE")=>vec!["Sale Challans","Payment / Receipt","Reports"],Some("PURCHASE")=>vec!["Purchase Challans","Payment / Receipt","Reports"],_=>vec!["Purchase Challans","Sale Challans","Payment / Receipt","Reports"]},
  "stock:locations"=>vec!["Items","Purchase Challans","Sale Challans","Item Opening Balances","Transfer","Reports","Locations"],
  "audit:list"=>vec!["Audit Log"], "items:attributes"|"items:brand:usage"=>vec!["Items","Purchase Challans","Sale Challans"],
  "items:categories"=>vec!["Categories"], "stock:quantity"=>vec!["Items","Transfer"],
  "stock:movements"=>vec!["Reports","Transfer","Item Opening Balances","Locations","Items","Purchase Challans","Sale Challans"],
  "stock:openings"=>vec!["Item Opening Balances"], "cheques:list"=>vec!["Cheque Register","Cheque Detail","Journal Voucher","Payment / Receipt","Payment / Receipt (view only)","Reports"],
  "vouchers:list"=>vec!["Journal Voucher","Payment / Receipt","Payment / Receipt (view only)","Reports"],
  "accounts:save"|"accounts:remove"=>vec!["Chart of Accounts"],
  "items:save"|"items:remove"=>vec!["Items"],
  "pendingGoods:list"|"pendingGoods:save"|"pendingGoods:remove"=>vec!["Items"],
  "items:category:save"|"items:category:delete"=>vec!["Categories"],
  "items:category:rename"=>vec!["Categories","Items"],
  "items:attribute:add"|"items:brand:rename"|"items:brand:delete"=>vec!["Items","Purchase Challans","Sale Challans"],
  "cheques:save"=>vec!["Cheque Register","Cheque Detail","Journal Voucher"], "cheques:remove"=>vec!["Cheque Register","Cheque Detail"],
  "vouchers:save"=>vec![match args.first().and_then(|v|v.get("type")).and_then(|v|v.as_str()).unwrap_or("JOURNAL VOUCHER").to_uppercase().as_str(){"VOUCHER"|"JOURNAL VOUCHER"=>"Journal Voucher","PAYMENT"|"RECEIPT"=>"Payment / Receipt",_=>"Journal Voucher"}],
  "vouchers:remove"=>{let number=args.first().and_then(|v|v.as_str()).unwrap_or("");let kind=db.lock().ok()?.query_row("SELECT voucher_type FROM vouchers WHERE number=?1",[number],|r|r.get::<_,String>(0)).optional().ok().flatten();match kind.as_deref(){Some("VOUCHER"|"JOURNAL VOUCHER")=>vec!["Journal Voucher"],Some("PAYMENT"|"RECEIPT")=>vec!["Payment / Receipt"],_=>vec![]}},
  "locations:save"|"locations:remove"=>vec!["Locations"],
  "stock:opening:update"=>vec!["Item Opening Balances","Items"], "stock:opening:remove"=>vec!["Item Opening Balances"],
  "company:save"=>vec!["User Rights"],
  "stock:opening:add"=>vec!["Item Opening Balances","Items"], "stock:transfer"|"stock:transfer:update"|"stock:transfer:remove"=>vec!["Transfer"],
  "challans:post"|"challans:update"=>vec![if args.first().and_then(|v|v.get("type")).and_then(|v|v.as_str())==Some("SALE"){"Sale Challans"}else{"Purchase Challans"}],
  "challans:remove"=>{let number=args.first().and_then(|v|v.as_str()).unwrap_or("");let kind=db.lock().ok()?.query_row("SELECT type FROM challans WHERE number=?1",[number],|r|r.get::<_,String>(0)).optional().ok().flatten();vec![if kind.as_deref()==Some("SALE"){"Sale Challans"}else{"Purchase Challans"}]},
  _=>return None
 }) }
fn rpc_dispatch(channel:&str,args:&[serde_json::Value],session:&OfficeSession,db:&Arc<Mutex<Connection>>,admin_unlocks:&Arc<RpcAdminUnlockState>,app:&tauri::AppHandle)->Result<serde_json::Value,String>{
  if channel=="security:unlock" {let password=args.first().and_then(|v|v.as_str()).ok_or("Admin-tools password is required")?;return rpc_unlock_admin_tools(admin_unlocks,db,&session.username,password);}
  if channel=="security:lock-admin-tools" {admin_unlocks.0.lock().map_err(|e|e.to_string())?.remove(&session.username);return Ok(serde_json::Value::Null);}
  if channel=="security:configure-admin-tools-password" {let value=args.first().ok_or("Password settings are required")?;let current=value.get("currentPassword").and_then(|v|v.as_str()).unwrap_or("");let new=value.get("newPassword").and_then(|v|v.as_str()).unwrap_or("");if new.chars().count()<12{return Err("Admin-tools password must be at least 12 characters".into());}let conn=db.lock().map_err(|e|e.to_string())?;let stored:String=conn.query_row("SELECT admin_tools_password_hash FROM app_security WHERE id=1",[],|r|r.get(0)).map_err(|e|e.to_string())?;if !stored.is_empty()&&!verify_password(current,&stored){return Err("Current admin-tools password is incorrect".into());}let mut q=conn.prepare("SELECT password_hash FROM users").map_err(|e|e.to_string())?;let hashes=q.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;if hashes.iter().any(|hash|verify_password(new,hash)){return Err("Choose an admin-tools password that is different from every user sign-in password".into());}conn.execute("UPDATE app_security SET admin_tools_password_hash=?1 WHERE id=1",[hash_password(new)]).map_err(|e|e.to_string())?;conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,?2,'Admin-only pages')",rusqlite::params![session.username,if stored.is_empty(){"ADMIN_TOOLS_PASSWORD_SET"}else{"ADMIN_TOOLS_PASSWORD_UPDATE"}]).map_err(|e|e.to_string())?;admin_unlocks.0.lock().map_err(|e|e.to_string())?.clear();return Ok(serde_json::Value::Null);}
  if channel=="server:start" {let info=start_office_server_impl(app,&app.state::<OfficeDb>(),&app.state::<OfficeServerState>(),&app.state::<OfficeRpcEventState>())?;return serde_json::to_value(info).map_err(|e|e.to_string());}
  if channel=="server:stop" {stop_office_server_impl(app,&app.state::<OfficeServerState>())?;return Ok(serde_json::Value::Null);}
  if channel=="server:status" {let value=app.state::<OfficeServerState>().0.lock().map_err(|e|e.to_string())?.as_ref().map(|running|running.info.clone());return serde_json::to_value(value).map_err(|e|e.to_string());}
  if channel=="server:get-autostart" {return app.autolaunch().is_enabled().map(serde_json::Value::Bool).map_err(|e|e.to_string());}
  if channel=="server:set-autostart" {let enabled=args.first().and_then(|v|v.as_bool()).ok_or("Autostart value is required")?;if enabled{app.autolaunch().enable().map_err(|e|e.to_string())?;start_office_server_impl(app,&app.state::<OfficeDb>(),&app.state::<OfficeServerState>(),&app.state::<OfficeRpcEventState>())?;}else{app.autolaunch().disable().map_err(|e|e.to_string())?;}return app.autolaunch().is_enabled().map(serde_json::Value::Bool).map_err(|e|e.to_string());}
  if channel=="database:backup-directory" {return database_backup_directory_impl(app);}
  if channel=="database:verify" {return serde_json::to_value(database_verify_impl(&OfficeDb(db.clone()))?).map_err(|e|e.to_string());}
  if channel=="database:choose-backup-directory" {let fallback=database_backup_dir(app)?;let Some(selected)=app.dialog().file().set_title("Choose backup folder").blocking_pick_folder() else{return Ok(serde_json::json!({"canceled":true,"directory":fallback.to_string_lossy()}));};let directory=selected.into_path().map_err(|e|e.to_string())?;std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;let base=app.path().app_data_dir().map_err(|e|e.to_string())?;std::fs::create_dir_all(&base).map_err(|e|e.to_string())?;atomic_config_write(&base.join("backup-directory.json"),&serde_json::to_vec(&serde_json::json!({"directory":directory})).map_err(|e|e.to_string())?)?;return Ok(serde_json::json!({"canceled":false,"directory":directory.to_string_lossy()}));}
  if channel=="database:backup" {let directory=database_backup_dir(app)?;std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;let name=format!("purchase-sale-{}.sqlite",database_timestamp());let path=directory.join(&name);let conn=db.lock().map_err(|e|e.to_string())?;backup_connection(&conn,&path)?;conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'DATABASE_BACKUP',?2)",rusqlite::params![session.username,name]).map_err(|e|e.to_string())?;let bytes=std::fs::metadata(&path).map_err(|e|e.to_string())?.len();return Ok(serde_json::json!({"fileName":name,"bytes":bytes,"path":path.to_string_lossy()}));}
  if channel=="database:open-backups" {let directory=database_backup_dir(app)?;std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;app.opener().open_path(directory.to_string_lossy(),None::<&str>).map_err(|e|format!("Could not open backup folder: {e}"))?;return Ok(serde_json::Value::Null);}
  if channel=="users:list" {let conn=db.lock().map_err(|e|e.to_string())?;let mut q=conn.prepare("SELECT username,permissions,mac_address,is_admin FROM users ORDER BY username").map_err(|e|e.to_string())?;let rows=q.query_map([],|r|Ok(OfficeUser{username:r.get(0)?,permissions:normalize_permissions(r.get::<_,String>(1)?),mac_address:r.get(2)?,is_administrator:r.get::<_,i64>(3)?!=0})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;return serde_json::to_value(rows).map_err(|e|e.to_string());}
  if channel=="devices:list" {let conn=db.lock().map_err(|e|e.to_string())?;let mut q=conn.prepare("SELECT device_id,username,name,certificate_fingerprint,created_at,revoked_at FROM authorized_devices ORDER BY created_at DESC").map_err(|e|e.to_string())?;let rows=q.query_map([],|r|Ok(AuthorizedDevice{device_id:r.get(0)?,username:r.get(1)?,name:r.get(2)?,fingerprint:r.get(3)?,created_at:r.get(4)?,revoked_at:r.get(5)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;return serde_json::to_value(rows).map_err(|e|e.to_string());}
  if channel=="presets:list" {let rows=presets_list_impl(&OfficeDb(db.clone()))?;return serde_json::to_value(rows).map_err(|e|e.to_string());}
  if channel=="devices:create" {let value:serde_json::Value=rpc_decode_arg(args,0,"Device details are required")?;return devices_create_impl(value,app,&OfficeDb(db.clone()),&session.username);}
  if channel=="devices:revoke" {let device_id:String=rpc_decode_arg(args,0,"Device ID is required")?;let mut conn=db.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;let device:Option<(String,String)>=tx.query_row("SELECT name,username FROM authorized_devices WHERE device_id=?1 AND revoked_at=''",[&device_id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;let (name,user)=device.ok_or("Device is already revoked or does not exist")?;tx.execute("UPDATE authorized_devices SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE device_id=?1",[&device_id]).map_err(|e|e.to_string())?;audit(&tx,"DEVICE_REVOKE",&format!("{name} · {user}"))?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[&session.username]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;return Ok(serde_json::Value::Null);}
  if channel=="users:save" {let value:serde_json::Value=rpc_decode_arg(args,0,"User value is required")?;let username=required(&json_string(&value,"username",""),"User name")?;if username.chars().count()>80{return Err("User name must be 80 characters or fewer".into());}let password=json_string(&value,"password","");let raw=json_string(&value,"macAddress","").trim().to_ascii_uppercase();let compact=raw.replace(':',"").replace('-',"");if !compact.is_empty()&&(compact.len()!=12||!compact.bytes().all(|b|b.is_ascii_hexdigit())||compact=="000000000000"||compact=="FFFFFFFFFFFF"){return Err("Enter a valid MAC address, such as 00:1A:2B:3C:4D:5E".into());}let mac=if compact.is_empty(){String::new()}else{compact.as_bytes().chunks(2).map(|p|std::str::from_utf8(p).unwrap_or("")).collect::<Vec<_>>().join(":")};let requested:Vec<String>=serde_json::from_value(value.get("permissions").cloned().unwrap_or_default()).map_err(|e|e.to_string())?;let permissions=encode_permissions(&requested);if permissions.len()<=2{return Err("Select at least one page permission".into());}if !password.is_empty()&&password.len()<8{return Err("Passwords must be at least 8 characters".into());}let mut conn=db.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;let existing:Option<(String,String)>=tx.query_row("SELECT password_hash,permissions FROM users WHERE username=?1",[&username],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;if existing.is_none()&&password.len()<8{return Err("New user passwords must be at least 8 characters".into());}if existing.as_ref().is_some_and(|(_,p)|p.split('\u{1f}').any(|v|v=="User Rights"))&&!permissions.iter().any(|p|p=="User Rights"){let count:i64=tx.query_row("SELECT COUNT(*) FROM users WHERE username<>?1 AND instr('|'||replace(permissions,char(31),'|')||'|','|User Rights|')>0",[&username],|r|r.get(0)).map_err(|e|e.to_string())?;if count==0{return Err("At least one user must retain User Rights".into());}}let hash=if password.is_empty(){existing.as_ref().map(|v|v.0.clone()).unwrap_or_default()}else{hash_password(&password)};let joined=permissions.join("\u{1f}");tx.execute("INSERT INTO users(username,password_hash,permissions,mac_address) VALUES(?1,?2,?3,?4) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,permissions=excluded.permissions,mac_address=excluded.mac_address",rusqlite::params![username,hash,joined,mac]).map_err(|e|e.to_string())?;audit(&tx,if existing.is_some(){"USER_UPDATE"}else{"USER_SAVE"},&username)?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[&session.username]).map_err(|e|e.to_string())?;let row=tx.query_row("SELECT username,permissions,mac_address,is_admin FROM users WHERE username=?1",[&username],|r|Ok(OfficeUser{username:r.get(0)?,permissions:normalize_permissions(r.get::<_,String>(1)?),mac_address:r.get(2)?,is_administrator:r.get::<_,i64>(3)?!=0})).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;return serde_json::to_value(row).map_err(|e|e.to_string());}
  if channel=="users:remove" {let username:String=rpc_decode_arg(args,0,"User name is required")?;if username==session.username{return Err("You cannot delete the signed-in user".into());}let mut conn=db.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;let count:i64=tx.query_row("SELECT COUNT(*) FROM users",[],|r|r.get(0)).map_err(|e|e.to_string())?;if count<=1{return Err("The last user account cannot be deleted".into());}let admin:Option<i64>=tx.query_row("SELECT is_admin FROM users WHERE username=?1",[&username],|r|r.get(0)).optional().map_err(|e|e.to_string())?;if admin.ok_or("User does not exist")?!=0{let other:i64=tx.query_row("SELECT COUNT(*) FROM users WHERE username<>?1 AND is_admin=1",[&username],|r|r.get(0)).map_err(|e|e.to_string())?;if other==0{return Err("At least one administrator account must remain".into());}}tx.execute("DELETE FROM users WHERE username=?1",[&username]).map_err(|e|e.to_string())?;tx.execute("UPDATE authorized_devices SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username=?1 AND revoked_at=''",[&username]).map_err(|e|e.to_string())?;audit(&tx,"USER_DELETE",&username)?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[&session.username]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;return Ok(serde_json::Value::Null);}
  if channel=="presets:remove" {let name:String=rpc_decode_arg(args,0,"Preset name is required")?;let rows=presets_remove_impl(&name,&OfficeDb(db.clone()),&session.username,"PERMISSION_PRESET_REMOVE")?;return serde_json::to_value(rows).map_err(|e|e.to_string());}
  if channel=="presets:save" {let value:serde_json::Value=rpc_decode_arg(args,0,"Preset value is required")?;let rows=presets_save_impl(value,&OfficeDb(db.clone()),&session.username)?;return serde_json::to_value(rows).map_err(|e|e.to_string());}
  if channel=="reports:authorize-export" { return Ok(serde_json::Value::Null); }
  if channel=="reports:run" { let name=args.first().and_then(|v|v.as_str()).ok_or("Report name is required")?; let criteria:ReportCriteria=rpc_decode_arg(args,1,"Report criteria are required")?; return reports_run_impl(name,criteria,&OfficeDb(db.clone())); }
  if channel=="auth:logout"{let conn=db.lock().map_err(|e|e.to_string())?;conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'LOGOUT',?1)",[&session.username]).map_err(|e|e.to_string())?;return Ok(serde_json::Value::Null)}
  if channel == "audit:dependencies" { return serde_json::to_value(audit_dependencies_impl(&OfficeDb(db.clone()))?).map_err(|e|e.to_string()); }
  if channel == "dashboard:get" { return serde_json::to_value(dashboard_get_impl(&OfficeDb(db.clone()), &session.permissions)?).map_err(|e|e.to_string()); }
  if channel == "dashboard:preferences:get" { let conn=db.lock().map_err(|e|e.to_string())?; let row:Option<(String,String)>=conn.query_row("SELECT pinned_tasks,pinned_snapshot FROM dashboard_preferences WHERE username=?1",[&session.username],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?; let (tasks,snapshot)=row.unwrap_or_else(||("[\"purchase\",\"sale\",\"payment\",\"rateList\"]".into(),"[]".into())); return Ok(serde_json::json!({"pinnedTasks":serde_json::from_str::<Vec<String>>(&tasks).unwrap_or_default(),"pinnedSnapshot":serde_json::from_str::<Vec<String>>(&snapshot).unwrap_or_default()})); }
  if channel == "dashboard:preferences:save" { let value:serde_json::Value=rpc_decode_arg(args,0,"Dashboard preferences are required")?; let tasks=value.get("pinnedTasks").and_then(|v|v.as_array()).ok_or("Pinned pages must be a list")?; let snapshot=value.get("pinnedSnapshot").and_then(|v|v.as_array()).ok_or("Pinned values must be a list")?; if tasks.iter().chain(snapshot).any(|entry|!entry.is_string()){return Err("Pinned entries must be text values".into());} let tasks=serde_json::to_string(tasks).map_err(|e|e.to_string())?;let snapshot=serde_json::to_string(snapshot).map_err(|e|e.to_string())?;let conn=db.lock().map_err(|e|e.to_string())?;conn.execute("INSERT INTO dashboard_preferences(username,pinned_tasks,pinned_snapshot) VALUES(?1,?2,?3) ON CONFLICT(username) DO UPDATE SET pinned_tasks=excluded.pinned_tasks,pinned_snapshot=excluded.pinned_snapshot",rusqlite::params![session.username,tasks,snapshot]).map_err(|e|e.to_string())?;return Ok(serde_json::json!({"pinnedTasks":serde_json::from_str::<Vec<String>>(&tasks).unwrap_or_default(),"pinnedSnapshot":serde_json::from_str::<Vec<String>>(&snapshot).unwrap_or_default()})); }
  if channel == "company:get" { return serde_json::to_value(company_get_impl(&OfficeDb(db.clone()))?).map_err(|e|e.to_string()); }
  if channel == "company:logo" { return serde_json::to_value(company_logo_impl(&OfficeDb(db.clone()))?).map_err(|e|e.to_string()); }
  if channel == "ids:next" { return ids_next_impl(args.first().and_then(|v|v.as_str()).ok_or("ID type is required")?.to_owned(), &OfficeDb(db.clone())).map(serde_json::Value::String); }
  if channel == "company:save" {
    let value: CompanyProfile = serde_json::from_value(args.first().cloned().ok_or("Company profile is required")?).map_err(|e|e.to_string())?;
    return serde_json::to_value(company_save_impl(value, &OfficeDb(db.clone()))?).map_err(|e|e.to_string());
  }
  if channel == "stock:opening:add" {
    let value: OpeningInput = serde_json::from_value(args.first().cloned().ok_or("Opening balance is required")?).map_err(|e|e.to_string())?;
    return serde_json::to_value(stock_add_opening_impl(value, &OfficeDb(db.clone()))?).map_err(|e|e.to_string());
  }
  if channel == "stock:transfer" {
    let value: TransferInput = serde_json::from_value(args.first().cloned().ok_or("Transfer is required")?).map_err(|e|e.to_string())?;
    return serde_json::to_value(stock_transfer_impl(value, &OfficeDb(db.clone()))?).map_err(|e|e.to_string());
  }
  if channel == "stock:transfer:update" {
    let value: TransferUpdateInput = serde_json::from_value(args.first().cloned().ok_or("Transfer is required")?).map_err(|e|e.to_string())?;
    stock_transfer_update_impl(value, &OfficeDb(db.clone()))?;
    return Ok(serde_json::Value::Null);
  }
  if channel == "stock:transfer:remove" { stock_transfer_remove_impl(rpc_decode_arg(args,0,"Transfer ID is required")?, &OfficeDb(db.clone()))?; return Ok(serde_json::Value::Null); }
  if channel == "challans:post" || channel == "challans:update" {
    let value: ChallanInput = serde_json::from_value(args.first().cloned().ok_or("Challan value is required")?).map_err(|e|e.to_string())?;
    let result = if channel == "challans:post" { challans_post_impl(value, &OfficeDb(db.clone()))? } else { challans_update_impl(value, &OfficeDb(db.clone()))? };
    return serde_json::to_value(result).map_err(|e|e.to_string());
  }
  if channel == "challans:remove" { return challans_remove_impl(args.first().and_then(|v|v.as_str()).ok_or("Challan number is required")?.to_owned(), &OfficeDb(db.clone())).map(|_|serde_json::Value::Null); }
  let office_db = OfficeDb(db.clone());
  match channel {
    "accounts:save"=>return serde_json::to_value(accounts_save_impl(rpc_decode_arg(args,0,"Account value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "accounts:remove"=>{accounts_remove_impl(rpc_decode_arg(args,0,"Account code is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "items:save"=>return serde_json::to_value(items_save_impl(rpc_decode_arg(args,0,"Item value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:remove"=>{items_remove_impl(rpc_decode_arg(args,0,"Item code is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "pendingGoods:save"=>return serde_json::to_value(pending_goods_save_impl(rpc_decode_arg(args,0,"Pending goods value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "pendingGoods:remove"=>{pending_goods_remove_impl(rpc_decode_arg(args,0,"Pending goods ID is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "items:category:save"=>return serde_json::to_value(items_save_category_impl(rpc_decode_arg(args,0,"Category value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:attribute:add"=>return serde_json::to_value(items_add_attribute_impl(rpc_decode_arg(args,0,"Attribute value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:brand:rename"=>return serde_json::to_value(items_rename_brand_impl(rpc_decode_arg(args,0,"Old brand is required")?,rpc_decode_arg(args,1,"New brand is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:brand:delete"=>return serde_json::to_value(items_delete_brand_impl(rpc_decode_arg(args,0,"Brand name is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:category:rename"=>return serde_json::to_value(items_rename_category_impl(rpc_decode_arg(args,0,"Old category is required")?,rpc_decode_arg(args,1,"New category is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:category:delete"=>return serde_json::to_value(items_delete_category_impl(rpc_decode_arg(args,0,"Category name is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:unit:rename"=>return serde_json::to_value(items_rename_unit_impl(rpc_decode_arg(args,0,"Old unit is required")?,rpc_decode_arg(args,1,"New unit is required")?,&office_db)?).map_err(|e|e.to_string()),
    "items:unit:delete"=>return serde_json::to_value(items_delete_unit_impl(rpc_decode_arg(args,0,"Unit name is required")?,&office_db)?).map_err(|e|e.to_string()),
    "cheques:save"=>return serde_json::to_value(cheques_save_impl(rpc_decode_arg(args,0,"Cheque value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "cheques:remove"=>{cheques_remove_impl(rpc_decode_arg(args,0,"Cheque number is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "vouchers:save"=>return serde_json::to_value(vouchers_save_impl(rpc_decode_arg(args,0,"Voucher value is required")?,&office_db)?).map_err(|e|e.to_string()),
    "vouchers:remove"=>{vouchers_remove_impl(rpc_decode_arg(args,0,"Voucher number is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "locations:save"=>return serde_json::to_value(locations_save_impl(rpc_decode_arg(args,0,"Location is required")?,&office_db)?).map_err(|e|e.to_string()),
    "locations:remove"=>{locations_remove_impl(rpc_decode_arg(args,0,"Location name is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "stock:opening:update"=>{stock_update_opening_impl(rpc_decode_arg(args,0,"Opening balance is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    "stock:opening:remove"=>{stock_remove_opening_impl(rpc_decode_arg(args,0,"Opening ID is required")?,&office_db)?;return Ok(serde_json::Value::Null)},
    _=>{}
  }
  rpc_list_dispatch(channel,args,session,db)
}
fn rpc_list_dispatch(channel:&str,args:&[serde_json::Value],session:&OfficeSession,db:&Arc<Mutex<Connection>>)->Result<serde_json::Value,String>{
  let conn=db.lock().map_err(|e|e.to_string())?;
  match channel {
    "accounts:list"=>{let mut s=conn.prepare("SELECT code,description,parent_code,opening_balance,opening_balance_side,phone_no,ntn_number,mobile_no,gst_no,address,bank_name,bank_branch,system_managed FROM accounts ORDER BY rowid").map_err(|e|e.to_string())?;let mut rows=s.query_map([],|r|Ok(Account{code:r.get(0)?,description:r.get(1)?,parent_code:r.get(2)?,opening_balance:r.get(3)?,opening_balance_side:r.get(4)?,closing_balance:0.0,phone_no:r.get(5)?,ntn_number:r.get(6)?,mobile_no:r.get(7)?,gst_no:r.get(8)?,address:r.get(9)?,bank_name:r.get(10)?,bank_branch:r.get(11)?,system_managed:r.get(12)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;drop(s);for row in &mut rows{row.closing_balance=account_closing_balance(&conn,row)?;}serde_json::to_value(rows).map_err(|e|e.to_string())},
    "items:list"=>{let codes={let mut s=conn.prepare("SELECT code FROM items ORDER BY code").map_err(|e|e.to_string())?;s.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};let rows=codes.iter().map(|code|item_by_code(&conn,code)?.ok_or("Item disappeared while listing".to_owned())).collect::<Result<Vec<_>,String>>()?;serde_json::to_value(rows).map_err(|e|e.to_string())},
    "pendingGoods:list"=>serde_json::to_value(pending_goods_list(&conn)?).map_err(|e|e.to_string()),
    "items:attributes"=>serde_json::to_value(item_attributes(&conn)?).map_err(|e|e.to_string()),
    "items:categories"=>serde_json::to_value(item_categories(&conn)?).map_err(|e|e.to_string()),
    "items:brand:usage"=>{let name=args.first().and_then(|v|v.as_str()).ok_or("Brand name is required")?;serde_json::to_value(item_brand_usage(&conn,name)?).map_err(|e|e.to_string())},
    "stock:locations"=>{let mut s=conn.prepare("SELECT name FROM locations ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;let rows=s.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;Ok(serde_json::Value::Array(rows.filter_map(Result::ok).map(serde_json::Value::String).collect()))},
    "stock:quantity"=>{let item=args.first().and_then(|v|v.as_str()).ok_or("Item code is required")?;let location=args.get(1).and_then(|v|v.as_str()).ok_or("Location is required")?;let quantity:f64=conn.query_row("SELECT COALESCE(SUM(quantity),0) FROM stock_movements WHERE item_code=?1 AND location=?2",rusqlite::params![item,location],|r|r.get(0)).map_err(|e|e.to_string())?;Ok(serde_json::json!(quantity))},
    "stock:movements"=>{let mut s=conn.prepare("SELECT m.id,m.date,m.document,m.type,m.item_code,m.location,m.quantity,m.rate,m.amount,COALESCE(NULLIF(m.brand,''),t.brand,''),COALESCE(NULLIF(m.category,''),t.category,'') FROM stock_movements m LEFT JOIN stock_transfers t ON t.transfer_id=m.document ORDER BY m.date DESC,m.id DESC").map_err(|e|e.to_string())?;let rows=s.query_map([],|r|Ok(StockMovement{id:r.get(0)?,date:r.get(1)?,document:r.get(2)?,movement_type:r.get(3)?,item_code:r.get(4)?,location:r.get(5)?,quantity:r.get(6)?,rate:r.get(7)?,amount:r.get(8)?,brand:r.get(9)?,category:r.get(10)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;serde_json::to_value(rows).map_err(|e|e.to_string())},
    "stock:openings"=>{let mut s=conn.prepare("SELECT m.id,m.date,m.document,m.item_code,i.description,m.location,m.quantity,m.rate,m.amount FROM stock_movements m LEFT JOIN items i ON i.code=m.item_code WHERE m.type='OPENING' ORDER BY m.date DESC,m.id DESC").map_err(|e|e.to_string())?;let rows=s.query_map([],|r|Ok(OpeningBalance{id:r.get(0)?,date:r.get(1)?,document:r.get(2)?,item_code:r.get(3)?,item_description:r.get(4)?,location:r.get(5)?,quantity:r.get(6)?,rate:r.get(7)?,amount:r.get(8)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;serde_json::to_value(rows).map_err(|e|e.to_string())},
    "cheques:list"=>{let mut s=conn.prepare("SELECT ch.number,ch.received_date,ch.cheque_date,ch.party,ch.amount,ch.status,COALESCE(ch.manual_id,''),ch.direction,ch.bank_account_code,COALESCE(a.bank_name,a.description,''),COALESCE(a.bank_branch,''),ch.bank_account_number,ch.cleared_date FROM cheques ch LEFT JOIN accounts a ON a.code=ch.bank_account_code ORDER BY ch.cheque_date DESC,ch.number DESC").map_err(|e|e.to_string())?;let rows=s.query_map([],|r|Ok(Cheque{number:r.get(0)?,received_date:r.get(1)?,date:r.get(2)?,party:r.get(3)?,amount:r.get(4)?,status:r.get(5)?,check_number:r.get(6)?,direction:r.get(7)?,bank_account_code:r.get(8)?,bank_name:r.get(9)?,bank_branch:r.get(10)?,bank_account_number:r.get(11)?,cleared_date:r.get(12)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;serde_json::to_value(rows).map_err(|e|e.to_string())},
    "vouchers:list"=>{let heads={let mut s=conn.prepare("SELECT number,date,COALESCE(narration,''),COALESCE(reference,''),voucher_type,payment_method,cheque_number,COALESCE(is_auto,0),COALESCE(source_challan,'') FROM vouchers ORDER BY date DESC,number DESC").map_err(|e|e.to_string())?;s.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,String>(6)?,r.get::<_,i64>(7)?,r.get::<_,String>(8)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};let mut out=Vec::new();for(number,date,narration,reference,kind,payment_method,cheque_number,is_auto,source_challan) in heads{let visible=session.permissions.iter().any(|p|p=="Reports")||match kind.as_str(){"VOUCHER"|"JOURNAL VOUCHER"=>session.permissions.iter().any(|p|p=="Journal Voucher"),"PAYMENT"|"RECEIPT"=>session.permissions.iter().any(|p|p=="Payment / Receipt"||p=="Payment / Receipt (view only)"),_=>false};if !visible{continue}let mut q=conn.prepare("SELECT line_number,account_code,debit,credit,payment_method,cheque_number,narration,system_generated FROM voucher_lines WHERE voucher_number=?1 ORDER BY line_number").map_err(|e|e.to_string())?;let lines=q.query_map([&number],|r|Ok(VoucherLine{line_number:r.get(0)?,account_code:r.get(1)?,debit:r.get(2)?,credit:r.get(3)?,payment_method:r.get(4)?,cheque_number:r.get(5)?,narration:r.get(6)?,system_generated:r.get(7)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;let allocations={let mut a=conn.prepare("SELECT challan_number,allocated_amount FROM payment_allocations WHERE voucher_number=?1 AND reversed=0 ORDER BY challan_number").map_err(|e|e.to_string())?;a.query_map([&number],|r|Ok(AllocationInput{challan_number:r.get(0)?,allocated_amount:r.get(1)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};out.push(Voucher{number,date,narration:Some(narration),reference:Some(reference),kind,payment_method,cheque_number,is_auto:is_auto!=0,source_challan,allocations,lines});}serde_json::to_value(out).map_err(|e|e.to_string())},
    "challans:list"=>{let kind=args.first().and_then(|v|v.as_str()).map(str::to_owned);serde_json::to_value(challans_list_with_connection(kind,&conn)?).map_err(|e|e.to_string())},
    "audit:list"=>{let mut s=conn.prepare("SELECT event_time,username,action,details FROM audit_events ORDER BY id DESC LIMIT 1000").map_err(|e|e.to_string())?;let rows=s.query_map([],|r|Ok(AuditEvent{event_time:r.get(0)?,username:r.get(1)?,action:r.get(2)?,details:r.get(3)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;serde_json::to_value(rows).map_err(|e|e.to_string())},
    _=>Err("Unsupported operation".into()) }
}
fn rpc_decode_arg<T: serde::de::DeserializeOwned>(args:&[serde_json::Value],index:usize,message:&str)->Result<T,String>{serde_json::from_value(args.get(index).cloned().ok_or_else(||message.to_owned())?).map_err(|e|e.to_string())}
fn bearer_token(header:&str)->Option<String>{
  header.lines().find_map(|line|{
    let (name,value)=line.split_once(':')?;
    if !name.trim().eq_ignore_ascii_case("authorization"){return None}
    let (scheme,token)=value.trim().split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer"){return None}
    let token=token.trim();
    if token.is_empty(){None}else{Some(token.to_owned())}
  })
}
fn rpc_send(stream:&mut openssl::ssl::SslStream<TcpStream>, status:u16, value:serde_json::Value){let body=value.to_string();let text=format!("HTTP/1.1 {status} OK\r\ncontent-type: application/json; charset=utf-8\r\ncontent-length: {}\r\ncache-control: no-store\r\nconnection: close\r\nx-content-type-options: nosniff\r\n\r\n{body}",body.len());let _=stream.write_all(text.as_bytes());let _=stream.flush();}

fn attach_main_window_download_handler(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
  let config = app.config().app.windows.iter().find(|window| window.label == "main")
    .ok_or_else(|| std::io::Error::other("Main window configuration is missing"))?.clone();
  let app_handle = app.handle().clone();
  let download_directory = app.path().download_dir().or_else(|_| app.path().app_data_dir())?;
  let staging_directory = app.path().app_data_dir()?.join("pending-screenshot-downloads");
  std::fs::create_dir_all(&staging_directory)?;
  let pending: ScreenshotDownloads = Arc::default();
  tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
    .on_download(move |_webview, event| match event {
      DownloadEvent::Requested { url, destination } => {
        let is_png = destination.extension().and_then(|ext| ext.to_str()).is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
          || url.path().to_ascii_lowercase().ends_with(".png");
        if !is_png { return true; }
        let file_name = destination.file_name().and_then(|name| name.to_str()).filter(|name| !name.is_empty()).unwrap_or("tradeledger-screenshot.png").to_owned();
        let staging_path = staging_directory.join(format!("tradeledger-{}-{}.png", now_ms(), hex::encode(rand::random::<[u8; 8]>())));
        *destination = staging_path.clone();
        if let Ok(mut paths) = pending.lock() { paths.insert(url.to_string(), (staging_path, file_name)); }
        true
      }
      DownloadEvent::Finished { url, path, success } => {
        let download = pending.lock().ok().and_then(|mut paths| paths.remove(url.as_str()));
        if let Some((staging_path, file_name)) = download {
          if !success {
            let final_path = path.unwrap_or(staging_path.clone());
            let _ = std::fs::remove_file(staging_path);
            let _ = app_handle.emit("app:screenshot-download-complete", serde_json::json!({"state":"interrupted","path":final_path.to_string_lossy()}));
            return true;
          }
          let app = app_handle.clone();
          let directory = download_directory.clone();
          let cleanup_path = staging_path.clone();
          let finish = move || {
            let mut dialog = app.dialog().file().set_title("Save DevTools screenshot")
              .set_directory(&directory).set_file_name(file_name).add_filter("PNG image", &["png"]);
            if let Some(window) = app.get_webview_window("main") { dialog = dialog.set_parent(&window); }
            let selected = dialog.blocking_save_file();
            let Some(target) = selected.and_then(|file| file.into_path().ok()) else {
              let _ = std::fs::remove_file(&staging_path);
              return;
            };
            let saved = std::fs::copy(&staging_path, &target).is_ok();
            let _ = std::fs::remove_file(&staging_path);
            let _ = app.emit("app:screenshot-download-complete", serde_json::json!({"state":if saved {"completed"} else {"interrupted"},"path":target.to_string_lossy()}));
          };
          if thread::Builder::new().name("tradeledger-screenshot-save-dialog".into()).spawn(finish).is_err() {
            let _ = std::fs::remove_file(cleanup_path);
            let _ = app_handle.emit("app:screenshot-download-complete", serde_json::json!({"state":"interrupted","path":""}));
          }
        }
        true
      }
      _ => true,
    })
    .build()?;
  Ok(())
}
#[tauri::command(rename="server:status")]
fn server_status(state: tauri::State<'_, AuthState>, server: tauri::State<'_, OfficeServerState>) -> Result<Option<OfficeServerInfo>, String> {
  require_server_admin(&state, true)?; Ok(server.0.lock().map_err(|e| e.to_string())?.as_ref().map(|running| running.info.clone()))
}
fn stop_office_server_impl(app:&tauri::AppHandle, server:&OfficeServerState)->Result<(),String>{
  {
    let mut running=server.0.lock().map_err(|e|e.to_string())?;
    if let Some(mut current)=running.take(){current.stop.store(true,Ordering::SeqCst);if let Some(handle)=current.thread.take(){let _=handle.join();}}
  }
  emit_sync_status(app);
  Ok(())
}
#[tauri::command(rename="server:stop")]
fn server_stop(app: tauri::AppHandle, state: tauri::State<'_, AuthState>, server: tauri::State<'_, OfficeServerState>) -> Result<(), String> {
  require_server_admin(&state, true)?;
  stop_office_server_impl(&app,&server)
}
#[tauri::command(rename="server:start")]
fn server_start(app: tauri::AppHandle, state: tauri::State<'_, AuthState>, db: tauri::State<'_, OfficeDb>, server: tauri::State<'_, OfficeServerState>, events:tauri::State<'_,OfficeRpcEventState>) -> Result<OfficeServerInfo, String> {
  require_server_admin(&state, true)?;
  start_office_server_impl(&app, &db, &server, &events)
}
fn start_office_server_impl(app: &tauri::AppHandle, db: &OfficeDb, server: &OfficeServerState, events: &OfficeRpcEventState) -> Result<OfficeServerInfo, String> {
  let mut running = server.0.lock().map_err(|e| e.to_string())?;
  if let Some(current) = running.as_ref() { return Ok(current.info.clone()); }
  let info = start_rpc_server(app, db.0.clone())?;
  let stop = Arc::new(AtomicBool::new(false));
  let thread_stop = stop.clone();
  let thread_db = db.0.clone();
  let listener = TcpListener::bind(("0.0.0.0", 48391)).map_err(|error| format!("Could not start shared-office server: {error}"))?;
  listener.set_nonblocking(true).map_err(|error| error.to_string())?;
  let ca = device_authority(app)?.1;
  let tls = rpc_tls_acceptor(app, &ca)?;
  let thread_app = app.clone();
  let thread_events=events.clone();
  let thread = thread::Builder::new().name("tradeledger-office-rpc".into()).spawn(move || rpc_accept_loop(listener, tls, thread_db, thread_stop, thread_app, thread_events)).map_err(|error| error.to_string())?;
  *running = Some(RunningOfficeServer { info: info.clone(), stop, thread: Some(thread) });
  drop(running);
  emit_sync_status(app);
  Ok(info)
}
#[tauri::command(rename="server:get-autostart")]
fn server_get_autostart(app: tauri::AppHandle, state: tauri::State<'_, AuthState>) -> Result<bool, String> {
  require_server_admin(&state, true)?;
  app.autolaunch().is_enabled().map_err(|e| e.to_string())
}
#[tauri::command(rename="server:set-autostart")]
fn server_set_autostart(app: tauri::AppHandle, enabled: bool, state: tauri::State<'_, AuthState>) -> Result<bool, String> {
  require_server_admin(&state, true)?;
  if enabled {
    app.autolaunch().enable().map_err(|e| e.to_string())?;
    start_office_server_impl(&app, &app.state::<OfficeDb>(), &app.state::<OfficeServerState>(), &app.state::<OfficeRpcEventState>())?;
  } else {
    app.autolaunch().disable().map_err(|e| e.to_string())?;
  }
  app.autolaunch().is_enabled().map_err(|e| e.to_string())
}
#[tauri::command(rename="server:allow-firewall")]
async fn server_allow_firewall(state: tauri::State<'_, AuthState>) -> Result<String, String> {
  require_server_admin(&state, true)?;
  #[cfg(target_os = "windows")]
  {
    tauri::async_runtime::spawn_blocking(|| {
      let script = "Remove-NetFirewallRule -DisplayName 'TradeLedger Office Shared Server' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'TradeLedger Office Shared Server' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 48391 -Profile Any | Out-Null";
      let encoded = BASE64.encode(script.encode_utf16().flat_map(|unit| unit.to_le_bytes()).collect::<Vec<u8>>());
      let command = format!("Start-Process -FilePath powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','{encoded}'");
      let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &command])
        .output()
        .map_err(|error| format!("Could not start Windows Firewall setup: {error}"))?;
      if output.status.success() {
        Ok("Windows Firewall rule added for inbound TCP port 48391".to_owned())
      } else {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        Err(format!("Windows Firewall rule was not added{}. Approve the administrator prompt, then try again.", if detail.is_empty() { String::new() } else { format!(": {detail}") }))
      }
    }).await.map_err(|error| error.to_string())?
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = state;
    Err("Windows Firewall setup is only available on Windows".into())
  }
}
fn bootstrap_identity(app: &tauri::AppHandle) -> Result<(BootstrapRequest, SigningKey), String> {
  fn load_identity(path: &Path, malformed_is_error: bool) -> Result<Option<(BootstrapRequest, SigningKey)>, String> {
    if !path.exists() { return Ok(None); }
    let parsed = (|| -> Result<(BootstrapRequest, SigningKey), String> {
      let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
      let encoded = saved["privateKey"].as_str().ok_or("Saved installation identity is invalid")?;
      let secret: [u8; 32] = BASE64.decode(encoded).map_err(|e|e.to_string())?.try_into().map_err(|_|"Saved installation identity is invalid")?;
      let key = SigningKey::from_bytes(&secret);
      let request = BootstrapRequest { version:1, request_id:saved["requestId"].as_str().ok_or("Saved installation identity is invalid")?.to_owned(), installation_public_key:saved["installationPublicKey"].as_str().ok_or("Saved installation identity is invalid")?.to_owned(), first_admin_username:None };
      let expected = format!("-----BEGIN PUBLIC KEY-----\n{}\n-----END PUBLIC KEY-----\n",BASE64.encode([b"\x30\x2a\x30\x05\x06\x03\x2b\x65\x70\x03\x21\x00".as_slice(),key.verifying_key().as_bytes()].concat()));
      if request.installation_public_key != expected { return Err("Saved installation identity is invalid".into()); }
      Ok((request,key))
    })();
    match parsed { Ok(identity)=>Ok(Some(identity)), Err(_) if !malformed_is_error=>Ok(None), Err(error)=>Err(error) }
  }

  let directory = bootstrap_dir(app)?;
  let tauri_path = directory.join("tauri-bootstrap-installation.json");
  let legacy_path = directory.join("bootstrap-installation.json");
  if let Some(identity) = load_identity(&tauri_path, true)? { return Ok(identity); }
  // Reuse an older Tauri identity when it is valid. An Electron safeStorage identity
  // has a different format and stays untouched while Tauri creates its own identity.
  if let Some(identity) = load_identity(&legacy_path, false)? { return Ok(identity); }
  let mut secret=[0u8;32]; rand::thread_rng().fill_bytes(&mut secret); let key=SigningKey::from_bytes(&secret); let mut id=[0u8;24];rand::thread_rng().fill_bytes(&mut id);
  let pubkey=format!("-----BEGIN PUBLIC KEY-----\n{}\n-----END PUBLIC KEY-----\n",BASE64.encode([b"\x30\x2a\x30\x05\x06\x03\x2b\x65\x70\x03\x21\x00".as_slice(),key.verifying_key().as_bytes()].concat())); let request=BootstrapRequest{version:1,request_id:URL_SAFE_NO_PAD.encode(id),installation_public_key:pubkey,first_admin_username:None};
  let value=serde_json::json!({"version":1,"requestId":request.request_id,"installationPublicKey":request.installation_public_key,"privateKey":BASE64.encode(secret)}); let bytes=serde_json::to_vec(&value).map_err(|e|e.to_string())?; std::fs::write(&tauri_path,bytes).map_err(|e|e.to_string())?; #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(tauri_path, std::fs::Permissions::from_mode(0o600)).map_err(|e|e.to_string())?; } Ok((request,key))
}

fn bootstrap_approval_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let directory = bootstrap_dir(app)?;
  if directory.join("tauri-bootstrap-installation.json").exists() {
    Ok(directory.join("tauri-bootstrap-approval.json"))
  } else {
    Ok(directory.join("bootstrap-approval.json"))
  }
}

fn grant_payload(g:&serde_json::Value)->String { format!("{{\"version\":{},\"scope\":{},\"requestId\":{},\"installationPublicKey\":{},\"firstAdminUsername\":{},\"issuedAt\":{},\"expiresAt\":{}}}",g["version"],g["scope"],g["requestId"],g["installationPublicKey"],g["firstAdminUsername"],g["issuedAt"],g["expiresAt"]) }
fn verify_bootstrap_grant(g:&serde_json::Value,r:&BootstrapRequest,now:u64)->bool {
  if g["version"]!=1 || g["scope"]!="tradeledger-company-installation" || g["requestId"]!=r.request_id || g["installationPublicKey"]!=r.installation_public_key || g["firstAdminUsername"].as_str()!=r.first_admin_username.as_deref() {return false}
  let issued=match g["issuedAt"].as_u64(){Some(v)=>v,None=>return false};let expires=match g["expiresAt"].as_u64(){Some(v)=>v,None=>return false}; if issued>now+300_000||expires<=now||expires<=issued||expires-issued>72*60*60*1000{return false}
  let key_data=match BASE64.decode(include_str!("../bootstrap-owner-public.pem").lines().filter(|l|!l.starts_with("---")).collect::<String>()){Ok(v)=>v,Err(_)=>return false};let key_bytes: [u8;32]=match key_data.get(key_data.len().saturating_sub(32)..).and_then(|v|v.try_into().ok()){Some(v)=>v,None=>return false};let key=match VerifyingKey::from_bytes(&key_bytes){Ok(v)=>v,Err(_)=>return false};let sig=match g["signature"].as_str().and_then(|s|BASE64.decode(s).ok()).and_then(|s|Signature::from_slice(&s).ok()){Some(v)=>v,None=>return false};key.verify(grant_payload(g).as_bytes(),&sig).is_ok()
}
fn encrypt_approval(key:&SigningKey,plain:&[u8])->Result<Vec<u8>,String>{let cipher=XChaCha20Poly1305::new_from_slice(key.as_bytes()).map_err(|e|e.to_string())?;let mut nonce=[0u8;24];rand::thread_rng().fill_bytes(&mut nonce);let mut out=nonce.to_vec();out.extend(cipher.encrypt(XNonce::from_slice(&nonce),plain).map_err(|e|e.to_string())?);Ok(out)}
fn decrypt_approval(key:&SigningKey,data:&[u8])->Result<Vec<u8>,String>{if data.len()<24{return Err("Saved installation approval is invalid".into())}let cipher=XChaCha20Poly1305::new_from_slice(key.as_bytes()).map_err(|e|e.to_string())?;cipher.decrypt(XNonce::from_slice(&data[..24]),&data[24..]).map_err(|_|"Saved installation approval cannot be opened".to_string())}
fn bootstrap_status(app:&tauri::AppHandle)->Result<InstallationApprovalStatus,String>{let (request,key)=bootstrap_identity(app)?;let path=bootstrap_approval_path(app)?;let mut authorized=false;let mut username=None;if path.exists(){let bytes=std::fs::read(path).map_err(|e|e.to_string())?;let value:serde_json::Value=serde_json::from_slice(&decrypt_approval(&key,&bytes)?).map_err(|e|e.to_string())?;let accepted=value["acceptedAt"].as_u64().unwrap_or(0);let saved:BootstrapRequest=serde_json::from_value(value["request"].clone()).unwrap_or(request.clone());if saved.request_id==request.request_id&&saved.installation_public_key==request.installation_public_key&&accepted<=now_ms()+300_000&&verify_bootstrap_grant(&value["grant"],&saved,accepted){authorized=true;username=saved.first_admin_username;}} Ok(InstallationApprovalStatus{authorized,request:Some(request),authorized_first_admin_username:username,error:None})}
#[tauri::command(rename="auth:status")]
fn auth_status(app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{let local=bootstrap_status(&app)?;let conn=db.0.lock().map_err(|e|e.to_string())?;let has_users:bool=conn.query_row("SELECT EXISTS(SELECT 1 FROM users)",[],|r|r.get(0)).map_err(|e|e.to_string())?;let has_company:bool=conn.query_row("SELECT EXISTS(SELECT 1 FROM company_profile WHERE id=1 AND name!='')",[],|r|r.get(0)).map_err(|e|e.to_string())?;let has_admin:bool=conn.query_row("SELECT admin_tools_password_hash!='' FROM app_security WHERE id=1",[],|r|r.get(0)).map_err(|e|e.to_string())?;let profile=if local.authorized{conn.query_row("SELECT name,address,phone,fiscal_year,'' FROM company_profile WHERE id=1",[],|r|Ok(CompanyProfile{name:r.get(0)?,address:r.get(1)?,phone:r.get(2)?,fiscal_year:r.get(3)?,logo_path:r.get(4)?})).optional().map_err(|e|e.to_string())?}else{None};drop(conn);let auth=state.0.lock().map_err(|e|e.to_string())?;let session=auth.session.clone().filter(|_|local.authorized);let admin_tools_unlocked_until=session.as_ref().and_then(|session|active_admin_unlock_expiry(&auth,&session.username,now_ms()));Ok(serde_json::json!({"hasUsers":has_users,"hasCompanyProfile":local.authorized&&has_company,"hasAdminToolsPassword":has_admin,"adminToolsUnlockedUntil":admin_tools_unlocked_until,"companyProfile":profile,"session":session,"localInstallation":local}))}
#[tauri::command(rename="auth:download-bootstrap-request")]
async fn auth_download_bootstrap_request(app:tauri::AppHandle,value:serde_json::Value)->Result<serde_json::Value,String>{
  let (base,_)=bootstrap_identity(&app)?;
  let first=value["firstAdminUsername"].as_str().map(str::to_owned);
  let username=first.as_ref().map(|s|s.trim().to_owned()).filter(|s|!s.is_empty());
  if first.is_some()&&username.is_none(){return Err("Enter the administrator name before saving the approval request".into())}
  let req=BootstrapRequest{first_admin_username:username,..base};
  let dialog_app=app.clone();
  let selected=tauri::async_runtime::spawn_blocking(move || {
    let mut dialog=dialog_app.dialog().file()
      .set_title("Save company owner approval request")
      .set_file_name("tradeledger-installation-request.json")
      .add_filter("JSON file",&["json"]);
    if let Some(parent)=dialog_app.get_webview_window("main") { dialog=dialog.set_parent(&parent); }
    dialog.blocking_save_file()
  }).await.map_err(|error|format!("Could not open the approval request save dialog: {error}"))?;
  let Some(out)=selected else{return Ok(serde_json::json!({"canceled":true,"path":null}))};
  let path=out.into_path().map_err(|e|e.to_string())?;
  std::fs::write(&path,serde_json::to_vec_pretty(&req).map_err(|e|e.to_string())?).map_err(|e|format!("Could not save approval request: {e}"))?;
  Ok(serde_json::json!({"canceled":false,"path":path.to_string_lossy()}))
}
#[tauri::command(rename="auth:authorize-bootstrap")]
fn auth_authorize_bootstrap(app:tauri::AppHandle,value:serde_json::Value)->Result<serde_json::Value,String>{let (base,key)=bootstrap_identity(&app)?;let supplied:BootstrapRequest=serde_json::from_value(value["request"].clone()).map_err(|e|e.to_string())?;if supplied.request_id!=base.request_id||supplied.installation_public_key!=base.installation_public_key{return Err("Approval request does not belong to this installation".into())}let grant=if let Some(s)=value["grant"].as_str(){serde_json::from_str(s).map_err(|e:serde_json::Error|e.to_string())?}else{value["grant"].clone()};if !verify_bootstrap_grant(&grant,&supplied,now_ms()){return Err("Approval is invalid, expired, or was issued for a different installation or administrator name".into())}let path=bootstrap_approval_path(&app)?;let tmp=path.with_extension("json.tmp");let plain=serde_json::to_vec(&serde_json::json!({"grant":grant,"request":supplied,"acceptedAt":now_ms()})).map_err(|e|e.to_string())?;std::fs::write(&tmp,encrypt_approval(&key,&plain)?).map_err(|e|e.to_string())?;std::fs::rename(tmp,path).map_err(|e|e.to_string())?;Ok(serde_json::json!({"authorized":true}))}
#[tauri::command(rename="auth:setup")]
fn auth_setup(value:SetupInput,app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<OfficeSession,String>{let approval=bootstrap_status(&app)?;if !approval.authorized{return Err("Owner approval is required before the first administrator can be registered".into())}let username=value.username.trim();if approval.authorized_first_admin_username.as_deref()!=Some(username){return Err("The owner approval is for a different administrator name. Request approval for the intended first administrator.".into())}if username.is_empty(){return Err("User name is required".into())}if value.password.len()<8{return Err("Password must be at least 8 characters".into())}let mut conn=db.0.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;if tx.query_row("SELECT EXISTS(SELECT 1 FROM users)",[],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("The company administrator is already registered".into())}let perms=["Overview","Company Profile","Chart of Accounts","Items","Categories","Locations","Item Opening Balances","Transfer","Cheque Register","Purchase Challans","Sale Challans","Journal Voucher","Payment / Receipt","Reports","User Rights","Audit Log","Database Tools","Manual"].join("\u{1f}");tx.execute("INSERT INTO users(username,password_hash,permissions,is_admin) VALUES(?1,?2,?3,1)",rusqlite::params![username,hash_password(&value.password),perms]).map_err(|e|e.to_string())?;tx.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'INITIAL_ADMIN_CREATED',?1)",[username]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;let session=OfficeSession{username:username.into(),permissions:perms.split('\u{1f}').map(str::to_owned).collect(),is_administrator:true};state.0.lock().map_err(|e|e.to_string())?.session=Some(session.clone());Ok(session)}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DashboardCounts { accounts: Option<i64>, items: Option<i64>, purchases_today: Option<f64>, sales_today: Option<f64>, challans_today: Option<i64> }
#[derive(Serialize)]
struct BrandTotal { brand: String, purchases: Option<f64>, sales: Option<f64> }
#[derive(Serialize)]
struct RecentChallan { number: String, #[serde(rename = "type")] kind: String, date: String, party: String, total: f64 }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Dashboard { today: String, counts: DashboardCounts, brand_totals: Vec<BrandTotal>, recent: Vec<RecentChallan>, can_see_recent: bool, stocked_items: Option<i64> }

fn db_path(app: &tauri::App) -> Result<PathBuf, String> {
  let directory = app.path().app_data_dir().map_err(|error| error.to_string())?;
  let path = resolve_db_path(&directory, std::env::var_os("PURCHASE_SALE_TAURI_DB_PATH").map(PathBuf::from));
  if let Some(parent) = path.parent() {
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
  }
  Ok(path)
}

fn resolve_db_path(app_data_dir: &Path, explicit: Option<PathBuf>) -> PathBuf {
  let Some(requested) = explicit else {
    return app_data_dir.join("tauri-office.sqlite3");
  };
  if requested.is_absolute() {
    requested
  } else {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join(requested)
  }
}

fn migrate_legacy_electron_data(_app: &tauri::App, target: &Path) -> Result<(), String> {
  if target.exists() { return Ok(()); }
  let mut roots = Vec::new();
  if let Some(explicit) = std::env::var_os("PURCHASE_SALE_DB_PATH") {
    roots.push(PathBuf::from(explicit));
  }
  #[cfg(target_os = "windows")]
  if let Some(local) = std::env::var_os("LOCALAPPDATA") { roots.push(PathBuf::from(local).join("PurchaseSaleOffice/data/purchase-sale.sqlite")); }
  #[cfg(target_os = "linux")]
  if let Some(home) = std::env::var_os("HOME") { roots.push(PathBuf::from(home).join(".config/TradeLedgerOffice/data/purchase-sale.sqlite")); }
  #[cfg(target_os = "macos")]
  if let Some(home) = std::env::var_os("HOME") { roots.push(PathBuf::from(home).join("Library/Application Support/TradeLedgerOffice/data/purchase-sale.sqlite")); }
  if let Some(home) = std::env::var_os("HOME") { roots.push(PathBuf::from(home).join(".config/TradeLedgerOffice/data/purchase-sale.sqlite")); }
  let Some(source) = roots.into_iter().find(|p| p.is_file() && p != target) else { return Ok(()); };
  // Use SQLite's online backup API so committed WAL data is included. The Electron
  // database and its sidecars are opened read-only and are never changed or removed.
  let source_db = Connection::open_with_flags(&source, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| format!("Could not open legacy Electron database: {e}"))?;
  let mut destination = Connection::open(target).map_err(|e| e.to_string())?;
  rusqlite::backup::Backup::new(&source_db, &mut destination).map_err(|e| e.to_string())?.run_to_completion(100, Duration::from_millis(25), None).map_err(|e| e.to_string())?;
  drop(destination);
  // Copy only absent config/key files; never overwrite Tauri state or mutate legacy files.
  let legacy_user_data = source.parent().and_then(Path::parent).unwrap_or_else(|| Path::new(""));
  let data_dir = target.parent().ok_or("Tauri app data directory is unavailable")?;
  for name in ["office-connection.json", "backup-directory.json", "bootstrap-installation.json", "bootstrap-approval.json", "office-device-credential.json"] {
    let old = legacy_user_data.join(name); let new = data_dir.join(name);
    if old.is_file() && !new.exists() { std::fs::copy(old, new).map_err(|e| e.to_string())?; }
  }
  for name in ["office-server-certificate", "office-device-authority"] {
    let old = legacy_user_data.join(name); let new = data_dir.join(name);
    if old.is_dir() && !new.exists() { copy_tree_read_only(&old, &new)?; }
  }
  Ok(())
}
fn copy_tree_read_only(source: &Path, destination: &Path) -> Result<(), String> {
  std::fs::create_dir_all(destination).map_err(|e| e.to_string())?;
  for entry in std::fs::read_dir(source).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?; let to = destination.join(entry.file_name());
    if entry.file_type().map_err(|e| e.to_string())?.is_file() && !to.exists() { std::fs::copy(entry.path(), to).map_err(|e| e.to_string())?; }
  }
  Ok(())
}

fn initialize_db(connection: &Connection) -> Result<(), String> {
  connection.execute_batch(
    "PRAGMA foreign_keys = ON;
     CREATE TABLE IF NOT EXISTS user_permission_presets (
       name TEXT PRIMARY KEY, description TEXT NOT NULL, permissions TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS audit_events (
       id INTEGER PRIMARY KEY AUTOINCREMENT, event_time TEXT NOT NULL,
       username TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS items (
       code TEXT PRIMARY KEY, description TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '',
       item_rate NUMERIC NOT NULL DEFAULT 0, sale_rate NUMERIC NOT NULL DEFAULT 0,
       purchase_rate NUMERIC NOT NULL DEFAULT 0, brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT ''
     );
     CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL DEFAULT '', permissions TEXT NOT NULL DEFAULT '', is_admin INTEGER NOT NULL DEFAULT 0, mac_address TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS dashboard_preferences (username TEXT PRIMARY KEY, pinned_tasks TEXT NOT NULL DEFAULT '[]', pinned_snapshot TEXT NOT NULL DEFAULT '[]');
     CREATE TABLE IF NOT EXISTS app_security (id INTEGER PRIMARY KEY CHECK(id=1), admin_tools_password_hash TEXT NOT NULL DEFAULT '');
     INSERT OR IGNORE INTO app_security(id, admin_tools_password_hash) VALUES (1, '');
     CREATE TABLE IF NOT EXISTS authorized_devices (device_id TEXT PRIMARY KEY, username TEXT NOT NULL, name TEXT NOT NULL, certificate_fingerprint TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS company_profile (id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', fiscal_year TEXT NOT NULL DEFAULT '', logo_path TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS accounts (code TEXT PRIMARY KEY, description TEXT NOT NULL DEFAULT '', parent_code TEXT, opening_balance NUMERIC NOT NULL DEFAULT 0, opening_balance_side TEXT NOT NULL DEFAULT 'DEBIT', account_type TEXT NOT NULL DEFAULT 'UNCLASSIFIED', phone_no TEXT NOT NULL DEFAULT '', ntn_number TEXT NOT NULL DEFAULT '', mobile_no TEXT NOT NULL DEFAULT '', gst_no TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', party_type TEXT NOT NULL DEFAULT '', cash_bank TEXT NOT NULL DEFAULT '', bank_name TEXT NOT NULL DEFAULT '', bank_branch TEXT NOT NULL DEFAULT '', system_managed INTEGER NOT NULL DEFAULT 0);
     CREATE TABLE IF NOT EXISTS banks (code TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', account_number TEXT, opening_balance NUMERIC NOT NULL DEFAULT 0, address TEXT, phone TEXT, ledger_account_code TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS item_category_assignments (item_code TEXT NOT NULL, category TEXT NOT NULL, PRIMARY KEY(item_code, category));
     CREATE TABLE IF NOT EXISTS cheques (number TEXT PRIMARY KEY, bank_code TEXT NOT NULL DEFAULT '', received_date TEXT NOT NULL DEFAULT '', cheque_date TEXT NOT NULL DEFAULT '', party TEXT NOT NULL DEFAULT '', amount NUMERIC NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT '', manual_id TEXT, direction TEXT NOT NULL DEFAULT '', bank_account_code TEXT NOT NULL DEFAULT '', bank_account_number TEXT NOT NULL DEFAULT '', cleared_date TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS cheque_status_history (id INTEGER PRIMARY KEY AUTOINCREMENT, cheque_number TEXT NOT NULL, status TEXT NOT NULL, changed_at TEXT NOT NULL, FOREIGN KEY(cheque_number) REFERENCES cheques(number));
     CREATE TABLE IF NOT EXISTS vouchers (number TEXT PRIMARY KEY, date TEXT NOT NULL DEFAULT '', narration TEXT, reference TEXT, voucher_type TEXT NOT NULL DEFAULT 'VOUCHER', payment_method TEXT NOT NULL DEFAULT '', cheque_number TEXT NOT NULL DEFAULT '', is_auto INTEGER NOT NULL DEFAULT 0, source_challan TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS voucher_lines (voucher_number TEXT NOT NULL, line_number INTEGER NOT NULL DEFAULT 0, account_code TEXT NOT NULL DEFAULT '', debit NUMERIC NOT NULL DEFAULT 0, credit NUMERIC NOT NULL DEFAULT 0, payment_method TEXT NOT NULL DEFAULT '', cheque_number TEXT NOT NULL DEFAULT '', narration TEXT NOT NULL DEFAULT '', system_generated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(voucher_number, line_number));
     CREATE TABLE IF NOT EXISTS challans (number TEXT PRIMARY KEY, type TEXT NOT NULL, date TEXT NOT NULL, party TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', add_on NUMERIC NOT NULL DEFAULT 0, reduction NUMERIC NOT NULL DEFAULT 0, total NUMERIC NOT NULL DEFAULT 0, due_date TEXT NOT NULL DEFAULT '', payment_status TEXT NOT NULL DEFAULT 'UNPAID', voucher_number TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS payment_allocations (voucher_number TEXT NOT NULL, challan_number TEXT NOT NULL, allocated_amount NUMERIC NOT NULL DEFAULT 0, reversed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', PRIMARY KEY(voucher_number, challan_number));
     CREATE TABLE IF NOT EXISTS challan_lines (challan_number TEXT NOT NULL, line_number INTEGER NOT NULL DEFAULT 0, item_code TEXT, item_label TEXT, quantity NUMERIC NOT NULL DEFAULT 0, rate NUMERIC NOT NULL DEFAULT 0, amount NUMERIC NOT NULL DEFAULT 0, purchase_rate NUMERIC NOT NULL DEFAULT 0, purchase_rate_percent NUMERIC NOT NULL DEFAULT 0, sale_rate NUMERIC NOT NULL DEFAULT 0, sale_rate_percent NUMERIC NOT NULL DEFAULT 0, discount_percent NUMERIC NOT NULL DEFAULT 0, discount_amount NUMERIC NOT NULL DEFAULT 0, brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', PRIMARY KEY(challan_number, line_number));
     CREATE TABLE IF NOT EXISTS item_brands (name TEXT PRIMARY KEY COLLATE NOCASE);
     CREATE TABLE IF NOT EXISTS item_categories (name TEXT PRIMARY KEY COLLATE NOCASE, description TEXT NOT NULL DEFAULT '');
     CREATE TABLE IF NOT EXISTS item_units (name TEXT PRIMARY KEY COLLATE NOCASE);
     CREATE TABLE IF NOT EXISTS item_brand_assignments (item_code TEXT NOT NULL, brand TEXT NOT NULL, PRIMARY KEY(item_code, brand));
     CREATE TABLE IF NOT EXISTS locations (name TEXT PRIMARY KEY COLLATE NOCASE);
     CREATE TABLE IF NOT EXISTS id_sequences (entity TEXT PRIMARY KEY, last_number INTEGER NOT NULL);
     CREATE TABLE IF NOT EXISTS stock_transfers (transfer_id TEXT PRIMARY KEY, transfer_date TEXT NOT NULL, item_code TEXT NOT NULL, from_location TEXT NOT NULL, to_location TEXT NOT NULL, quantity NUMERIC NOT NULL);
     CREATE TABLE IF NOT EXISTS pending_goods (
       id INTEGER PRIMARY KEY AUTOINCREMENT, party_name TEXT NOT NULL DEFAULT '',
       brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
       item_code TEXT NOT NULL, quantity NUMERIC NOT NULL DEFAULT 0,
       created_at TEXT NOT NULL DEFAULT ''
     );
     CREATE TABLE IF NOT EXISTS stock_movements (
       id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, document TEXT NOT NULL,
       type TEXT NOT NULL, item_code TEXT NOT NULL, location TEXT NOT NULL,
       quantity NUMERIC NOT NULL, rate NUMERIC NOT NULL, amount NUMERIC NOT NULL,
       brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT ''
     );
     ",
  ).map_err(|error| error.to_string())?;
  let challan_columns={let mut s=connection.prepare("PRAGMA table_info(challan_lines)").map_err(|e|e.to_string())?;s.query_map([],|r|r.get::<_,String>(1)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
  if !challan_columns.iter().any(|column|column=="unit"){connection.execute("ALTER TABLE challan_lines ADD COLUMN unit TEXT NOT NULL DEFAULT ''",[]).map_err(|e|e.to_string())?;}
  for (table, column, definition) in [
    ("users", "password_hash", "TEXT NOT NULL DEFAULT ''"), ("users", "permissions", "TEXT NOT NULL DEFAULT ''"),
    ("users", "is_admin", "INTEGER NOT NULL DEFAULT 0"), ("users", "mac_address", "TEXT NOT NULL DEFAULT ''"),
    ("authorized_devices", "revoked_at", "TEXT NOT NULL DEFAULT ''"),
    ("company_profile", "address", "TEXT NOT NULL DEFAULT ''"), ("company_profile", "phone", "TEXT NOT NULL DEFAULT ''"),
    ("company_profile", "fiscal_year", "TEXT NOT NULL DEFAULT ''"), ("company_profile", "logo_path", "TEXT NOT NULL DEFAULT ''"),
    ("items", "brand", "TEXT NOT NULL DEFAULT ''"),
    ("items", "category", "TEXT NOT NULL DEFAULT ''"),
    ("stock_movements", "brand", "TEXT NOT NULL DEFAULT ''"), ("stock_movements", "category", "TEXT NOT NULL DEFAULT ''"),
    ("accounts", "parent_code", "TEXT"), ("accounts", "opening_balance", "NUMERIC NOT NULL DEFAULT 0"),
    ("accounts", "opening_balance_side", "TEXT NOT NULL DEFAULT 'DEBIT'"), ("accounts", "phone_no", "TEXT NOT NULL DEFAULT ''"),
    ("accounts", "ntn_number", "TEXT NOT NULL DEFAULT ''"), ("accounts", "mobile_no", "TEXT NOT NULL DEFAULT ''"),
    ("accounts", "gst_no", "TEXT NOT NULL DEFAULT ''"), ("accounts", "account_type", "TEXT NOT NULL DEFAULT 'UNCLASSIFIED'"), ("accounts", "party_type", "TEXT NOT NULL DEFAULT ''"), ("accounts", "cash_bank", "TEXT NOT NULL DEFAULT ''"), ("accounts", "address", "TEXT NOT NULL DEFAULT ''"), ("accounts", "bank_name", "TEXT NOT NULL DEFAULT ''"), ("accounts", "bank_branch", "TEXT NOT NULL DEFAULT ''"), ("accounts", "system_managed", "INTEGER NOT NULL DEFAULT 0"),
    ("banks", "account_number", "TEXT"), ("banks", "opening_balance", "NUMERIC NOT NULL DEFAULT 0"),
    ("banks", "address", "TEXT"), ("banks", "phone", "TEXT"), ("banks", "ledger_account_code", "TEXT NOT NULL DEFAULT ''"),
    ("cheques", "bank_code", "TEXT NOT NULL DEFAULT ''"), ("cheques", "bank_account_number", "TEXT NOT NULL DEFAULT ''"), ("cheques", "received_date", "TEXT NOT NULL DEFAULT ''"), ("cheques", "cheque_date", "TEXT NOT NULL DEFAULT ''"),
    ("cheques", "party", "TEXT NOT NULL DEFAULT ''"), ("cheques", "amount", "NUMERIC NOT NULL DEFAULT 0"),
    ("cheques", "status", "TEXT NOT NULL DEFAULT ''"), ("cheques", "manual_id", "TEXT"),
    ("cheques", "direction", "TEXT NOT NULL DEFAULT ''"), ("cheques", "bank_account_code", "TEXT NOT NULL DEFAULT ''"),
    ("cheques", "cleared_date", "TEXT NOT NULL DEFAULT ''"),
    ("vouchers", "date", "TEXT NOT NULL DEFAULT ''"), ("vouchers", "narration", "TEXT"),
    ("vouchers", "reference", "TEXT"), ("vouchers", "voucher_type", "TEXT NOT NULL DEFAULT 'VOUCHER'"),
    ("vouchers", "payment_method", "TEXT NOT NULL DEFAULT ''"), ("vouchers", "cheque_number", "TEXT NOT NULL DEFAULT ''"),
    ("vouchers", "is_auto", "INTEGER NOT NULL DEFAULT 0"), ("vouchers", "source_challan", "TEXT NOT NULL DEFAULT ''"),
    ("challans", "type", "TEXT NOT NULL DEFAULT ''"), ("challans", "date", "TEXT NOT NULL DEFAULT ''"),
    ("challans", "party", "TEXT NOT NULL DEFAULT ''"), ("challans", "location", "TEXT NOT NULL DEFAULT ''"),
    ("challans", "description", "TEXT NOT NULL DEFAULT ''"), ("challans", "add_on", "NUMERIC NOT NULL DEFAULT 0"),
    ("challans", "reduction", "NUMERIC NOT NULL DEFAULT 0"), ("challans", "total", "NUMERIC NOT NULL DEFAULT 0"),
    ("challans", "due_date", "TEXT NOT NULL DEFAULT ''"), ("challans", "payment_status", "TEXT NOT NULL DEFAULT 'UNPAID'"),
    ("challans", "voucher_number", "TEXT NOT NULL DEFAULT ''"),
    ("challan_lines", "purchase_rate_percent", "NUMERIC NOT NULL DEFAULT 0"),
    ("challan_lines", "sale_rate_percent", "NUMERIC NOT NULL DEFAULT 0"),
    ("challan_lines", "category", "TEXT NOT NULL DEFAULT ''"),
    ("voucher_lines", "voucher_number", "TEXT NOT NULL DEFAULT ''"),
    ("voucher_lines", "line_number", "INTEGER NOT NULL DEFAULT 0"), ("voucher_lines", "account_code", "TEXT NOT NULL DEFAULT ''"),
    ("voucher_lines", "debit", "NUMERIC NOT NULL DEFAULT 0"), ("voucher_lines", "credit", "NUMERIC NOT NULL DEFAULT 0"),
    ("voucher_lines", "payment_method", "TEXT NOT NULL DEFAULT ''"), ("voucher_lines", "cheque_number", "TEXT NOT NULL DEFAULT ''"),
    ("voucher_lines", "narration", "TEXT NOT NULL DEFAULT ''"),
    ("voucher_lines", "system_generated", "INTEGER NOT NULL DEFAULT 0"),
    ("stock_transfers", "brand", "TEXT NOT NULL DEFAULT ''"),
    ("stock_transfers", "category", "TEXT NOT NULL DEFAULT ''"),
    ("challan_lines", "challan_number", "TEXT NOT NULL DEFAULT ''"), ("challan_lines", "line_number", "INTEGER NOT NULL DEFAULT 0"),
    ("challan_lines", "item_code", "TEXT"), ("challan_lines", "item_label", "TEXT"),
    ("challan_lines", "quantity", "NUMERIC NOT NULL DEFAULT 0"), ("challan_lines", "rate", "NUMERIC NOT NULL DEFAULT 0"),
    ("challan_lines", "amount", "NUMERIC NOT NULL DEFAULT 0"), ("challan_lines", "purchase_rate", "NUMERIC NOT NULL DEFAULT 0"),
    ("challan_lines", "sale_rate", "NUMERIC NOT NULL DEFAULT 0"), ("challan_lines", "discount_percent", "NUMERIC NOT NULL DEFAULT 0"),
    ("challan_lines", "discount_amount", "NUMERIC NOT NULL DEFAULT 0"), ("challan_lines", "brand", "TEXT NOT NULL DEFAULT ''"),
  ] {
    let mut statement = connection.prepare(&format!("PRAGMA table_info(\"{table}\")")).map_err(|error| error.to_string())?;
    let columns = statement.query_map([], |row| row.get::<_, String>(1)).map_err(|error| error.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
    if !columns.iter().any(|existing| existing == column) {
      connection.execute_batch(&format!("ALTER TABLE \"{table}\" ADD COLUMN \"{column}\" {definition}")).map_err(|error| error.to_string())?;
    }
  }
  // Backward-compatible defaults: existing challans gain a due date of
  // challan date + 30 days, and stale payment states are normalised.
  connection.execute("UPDATE challans SET due_date=date(date,'+30 days') WHERE due_date IS NULL OR trim(due_date)=''",[]).map_err(|e|e.to_string())?;
  connection.execute("UPDATE challans SET payment_status='UNPAID' WHERE payment_status NOT IN ('UNPAID','PARTIAL','PAID')",[]).map_err(|e|e.to_string())?;
  // Match Electron's initializeDatabase defaults. INSERT OR IGNORE restores
  // missing standard roots after an empty/reset database without replacing
  // existing accounts or user edits to their descriptions.
  connection.execute_batch(
    "INSERT OR IGNORE INTO accounts(code, description) VALUES
       ('1', 'Assets'), ('2', 'Liabilities'), ('3', 'Revenue'),
       ('4', 'Purchase Goods'), ('5', 'Sales'), ('6', 'Expenses');"
  ).map_err(|error| error.to_string())?;
  connection.execute("UPDATE cheques SET bank_account_code=(SELECT ledger_account_code FROM banks WHERE banks.code=cheques.bank_code) WHERE bank_account_code='' AND EXISTS(SELECT 1 FROM banks WHERE banks.code=cheques.bank_code AND ledger_account_code<>'')",[]).map_err(|e|e.to_string())?;
  Ok(())
}

fn open_app_database(path: &Path) -> Result<Connection, String> {
  let connection = Connection::open(path).map_err(|error| error.to_string())?;
  connection.create_scalar_function(
    "audit_actor",
    0,
    FunctionFlags::SQLITE_DETERMINISTIC,
    |_| Ok("system".to_owned()),
  ).map_err(|error| error.to_string())?;
  initialize_db(&connection)?;
  Ok(connection)
}

fn normalize_permissions(raw: String) -> Vec<String> {
  let mut permissions = Vec::new();
  for permission in raw.split('\u{1f}').filter(|value| !value.is_empty()) {
    let value = match permission { "Home" => "Overview", "Voucher" => "Journal Voucher", "Search Payment" => "Payment / Receipt (view only)", other => other };
    if !permissions.iter().any(|existing| existing == value) { permissions.push(value.to_owned()); }
  }
  permissions
}

fn audit(tx: &rusqlite::Transaction<'_>, action: &str, details: &str) -> Result<(), String> {
  tx.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ','now'),'system',?1,?2)", rusqlite::params![action, details]).map_err(|e|e.to_string())?; Ok(())
}
fn authorize_admin(state: &tauri::State<'_, AuthState>, needs_unlock: bool) -> Result<String, String> {
  let data = state.0.lock().map_err(|e| e.to_string())?;
  let session = data.session.as_ref().ok_or("Please sign in to continue")?;
  if !session.is_administrator { return Err("Only an administrator can perform this action".into()); }
  if needs_unlock && data.admin_unlocks.get(&session.username).copied().unwrap_or(0) <= now_ms() {
    return Err("Unlock admin-only pages with the separate admin-tools password first".into());
  }
  Ok(session.username.clone())
}
fn authorize_database_tools(state: &tauri::State<'_, AuthState>) -> Result<String, String> {
  let data = state.0.lock().map_err(|e| e.to_string())?;
  let session = data.session.as_ref().ok_or("Please sign in to continue")?;
  if !session.is_administrator && !session.permissions.iter().any(|permission| permission == "Database Tools") {
    return Err("Your account does not have Database Tools permission".into());
  }
  Ok(session.username.clone())
}
fn active_admin_unlock_expiry(data: &AuthData, username: &str, now: u64) -> Option<u64> {
  data.admin_unlocks.get(username).copied().filter(|expires| *expires > now)
}
fn encode_permissions(values: &[String]) -> Vec<String> {
  let mut output = Vec::new();
  for value in values.iter().map(|p| p.trim()).filter(|p| !p.is_empty() && *p != "Company Profile") {
    let normalized = match value { "Home" => "Overview", "Voucher" => "Journal Voucher", "Search Payment" => "Payment / Receipt (view only)", other => other };
    if !output.iter().any(|p| p == normalized) { output.push(normalized.to_owned()); }
  }
  output
}
fn required(value: &str, label: &str) -> Result<String,String> { let value=value.trim(); if value.is_empty(){Err(format!("{label} is required"))}else{Ok(value.to_owned())} }
fn positive(value:f64,label:&str)->Result<f64,String>{if !value.is_finite()||value<=0.0{Err(format!("{label} must be greater than zero"))}else{Ok(value)}}
fn nonnegative(value:f64,label:&str)->Result<f64,String>{if !value.is_finite()||value<0.0{Err(format!("{label} must be zero or greater"))}else{Ok(value)}}
fn valid_date(value:&str)->Result<(),String>{let parts:Vec<_>=value.split('-').collect();if parts.len()!=3||parts[0].len()!=4||parts[1].len()!=2||parts[2].len()!=2{return Err("Opening date must be a real date in yyyy-MM-dd format".into())} let (y,m,d):(i32,u32,u32)=match(parts[0].parse(),parts[1].parse(),parts[2].parse()){(Ok(y),Ok(m),Ok(d))=>(y,m,d),_=>return Err("Opening date must be a real date in yyyy-MM-dd format".into())}; if m==0||m>12||d==0||d>match m{1|3|5|7|8|10|12=>31,4|6|9|11=>30,_=>if y%4==0&&(y%100!=0||y%400==0){29}else{28}}{return Err("Opening date must be a real date in yyyy-MM-dd format".into())} Ok(())}
fn stock_at(tx:&rusqlite::Transaction<'_>,item:&str,location:&str)->Result<f64,String>{tx.query_row("SELECT COALESCE(SUM(quantity),0) FROM stock_movements WHERE item_code=?1 AND location=?2",[item,location],|r|r.get(0)).map_err(|e|e.to_string())}
fn known_location(tx:&rusqlite::Transaction<'_>,name:&str,label:&str)->Result<String,String>{let n=required(name,label)?; let found:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM locations WHERE name=?1)",[&n],|r|r.get(0)).map_err(|e|e.to_string())?;if !found{Err(format!("Unknown location: {n}"))}else{Ok(n)}}

fn json_string(v:&serde_json::Value,key:&str,default:&str)->String{v.get(key).and_then(|x|x.as_str()).unwrap_or(default).to_owned()}
fn json_number(v:&serde_json::Value,key:&str,default:f64)->f64{v.get(key).and_then(|x|x.as_f64()).unwrap_or(default)}
fn merge_fields(current:Option<serde_json::Value>,baseline:Option<&serde_json::Value>,mut proposed:serde_json::Value,fields:&[(&str,bool)],entity:&str)->Result<serde_json::Value,String>{
 let current=current.ok_or_else(||format!("This {entity} was deleted by another user. Refresh the list before saving."))?;
 if let Some(base)=baseline{let mut conflicts=Vec::new();for (key,numeric) in fields{let original=base.get(*key).cloned().unwrap_or(serde_json::Value::Null);let latest=current.get(*key).cloned().unwrap_or(serde_json::Value::Null);let submitted=proposed.get(*key).cloned().unwrap_or(serde_json::Value::Null);let equal=|a:&serde_json::Value,b:&serde_json::Value|if *numeric{a.as_f64().unwrap_or(0.0)==b.as_f64().unwrap_or(0.0)}else if a.is_null()||b.is_null(){a.is_null()&&b.is_null()||a.as_str().unwrap_or("")==b.as_str().unwrap_or("")}else{a==b};let changed_here=!equal(&submitted,&original);let changed_there=!equal(&latest,&original);if changed_here&&changed_there&&!equal(&submitted,&latest){conflicts.push(*key)}else if !changed_here&&changed_there{proposed[*key]=latest;}}
  if !conflicts.is_empty(){return Err(format!("This {entity} has newer changes from another user ({}). Reopen it and apply your changes again.",conflicts.join(", ")))}}
 Ok(proposed)
}
fn load_account(c:&Connection,code:&str)->Result<Option<Account>,String>{c.query_row("SELECT code,description,parent_code,opening_balance,opening_balance_side,phone_no,ntn_number,mobile_no,gst_no,address,bank_name,bank_branch,system_managed FROM accounts WHERE code=?1",[code],|r|Ok(Account{code:r.get(0)?,description:r.get(1)?,parent_code:r.get(2)?,opening_balance:r.get(3)?,opening_balance_side:r.get(4)?,closing_balance:0.0,phone_no:r.get(5)?,ntn_number:r.get(6)?,mobile_no:r.get(7)?,gst_no:r.get(8)?,address:r.get(9)?,bank_name:r.get(10)?,bank_branch:r.get(11)?,system_managed:r.get(12)?})).optional().map_err(|e|e.to_string())}
fn account_closing_balance(c:&Connection,a:&Account)->Result<f64,String>{
 let opening=if a.opening_balance_side=="CREDIT"{-a.opening_balance}else{a.opening_balance};
 let vouchers:f64=c.query_row("SELECT COALESCE(SUM(debit-credit),0) FROM voucher_lines WHERE account_code=?1",[&a.code],|r|r.get(0)).map_err(|e|e.to_string())?;
 let purchase:Option<String>=c.query_row("SELECT code FROM accounts WHERE description LIKE '%purchase%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
 let sales:Option<String>=c.query_row("SELECT code FROM accounts WHERE description LIKE '%sales%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
 // Challans with a linked auto-voucher are already represented by voucher_lines.
 // Keep the legacy challan-side balance only for rows created before auto-vouchers
 // were introduced, so posting a new challan cannot count its amount twice.
 let purchase_moves:f64=if purchase.as_deref()==Some(a.code.as_str()){c.query_row("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='PURCHASE' AND COALESCE(voucher_number,'')=''",[],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
 let sales_moves:f64=if sales.as_deref()==Some(a.code.as_str()){-c.query_row::<f64,_,_>("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='SALE' AND COALESCE(voucher_number,'')=''",[],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
 let party_moves:f64=c.query_row("SELECT COALESCE(SUM(CASE WHEN type='PURCHASE' THEN -total ELSE total END),0) FROM challans WHERE party=?1 AND COALESCE(voucher_number,'')=''",[&a.code],|r|r.get(0)).map_err(|e|e.to_string())?;
 let cheque_moves:f64=c.query_row("SELECT COALESCE(SUM(CASE WHEN direction='PAYMENT' AND party=?1 THEN amount WHEN direction='RECEIPT' AND party=?1 THEN -amount WHEN direction='PAYMENT' AND bank_account_code=?1 THEN -amount WHEN direction='RECEIPT' AND bank_account_code=?1 THEN amount ELSE 0 END),0) FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>''",[&a.code],|r|r.get(0)).map_err(|e|e.to_string())?;
 Ok(opening+vouchers+purchase_moves+sales_moves+party_moves+cheque_moves)
}
fn item_attributes(c:&Connection)->Result<ItemAttributes,String>{let brands={let mut s=c.prepare("SELECT name FROM item_brands ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};let categories={let mut s=c.prepare("SELECT name FROM item_categories ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};let units={let mut s=c.prepare("SELECT name FROM item_units UNION SELECT unit AS name FROM items WHERE trim(unit)<>'' ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};Ok(ItemAttributes{brands,categories,units})}
fn item_categories(c:&Connection)->Result<Vec<ItemCategory>,String>{let mut s=c.prepare("SELECT rowid,name,description FROM item_categories ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([],|r|Ok(ItemCategory{id:r.get(0)?,name:r.get(1)?,description:r.get(2)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())}
fn item_brand_usage(c:&Connection,name:&str)->Result<ItemBrandUsage,String>{let items=c.query_row("SELECT COUNT(DISTINCT item_code) FROM item_brand_assignments WHERE brand=?1",[name],|r|r.get(0)).map_err(|e|e.to_string())?;let challan_lines=c.query_row("SELECT COUNT(*) FROM challan_lines WHERE brand=?1",[name],|r|r.get(0)).map_err(|e|e.to_string())?;Ok(ItemBrandUsage{items,challan_lines})}
fn item_stock_breakdown(c:&Connection,code:&str)->Result<Vec<ItemStockBreakdown>,String>{let mut s=c.prepare("SELECT brand,category,location,SUM(quantity) FROM stock_movements WHERE item_code=?1 GROUP BY brand,category,location HAVING ABS(SUM(quantity))>0.0000001 ORDER BY brand COLLATE NOCASE,category COLLATE NOCASE,location COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([code],|r|Ok(ItemStockBreakdown{brand:r.get(0)?,category:r.get(1)?,location:r.get(2)?,quantity:r.get(3)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())}
fn item_by_code(c:&Connection,code:&str)->Result<Option<Item>,String>{let row=c.query_row("SELECT code,description,unit,item_rate,sale_rate,purchase_rate,COALESCE((SELECT SUM(quantity) FROM stock_movements WHERE item_code=items.code),0) FROM items WHERE code=?1",[code],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,f64>(3)?,r.get::<_,f64>(4)?,r.get::<_,f64>(5)?,r.get::<_,f64>(6)?))).optional().map_err(|e|e.to_string())?;let Some((code,description,unit,item_rate,sale_rate,purchase_rate,stock_quantity))=row else{return Ok(None)};let brands={let mut s=c.prepare("SELECT brand FROM item_brand_assignments WHERE item_code=?1 ORDER BY brand COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([&code],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};let categories={let mut s=c.prepare("SELECT category FROM item_category_assignments WHERE item_code=?1 ORDER BY category COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([&code],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};let stock_breakdown=item_stock_breakdown(c,&code)?;Ok(Some(Item{code,description,unit,item_rate,sale_rate,purchase_rate,stock_quantity,brands,categories,stock_breakdown}))}
fn due_date_for(tx:&rusqlite::Transaction<'_>,date:&str,provided:Option<&str>)->Result<String,String>{
 let candidate=provided.unwrap_or("").trim();
 if !candidate.is_empty(){valid_date(candidate).map_err(|_|"Due date must be a real date in yyyy-MM-dd format".to_string())?;return Ok(candidate.to_owned())}
 tx.query_row("SELECT date(?1,'+30 days')",[date],|r|r.get(0)).map_err(|e|e.to_string())
}
fn account_code_next(tx:&rusqlite::Transaction<'_>,parent:&str)->Result<String,String>{
 let root_codes:Vec<String>={let mut s=tx.prepare("SELECT code FROM accounts WHERE parent_code IS NULL").map_err(|e|e.to_string())?;s.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
 if parent.is_empty(){let roots:Vec<i64>=root_codes.iter().filter(|c|c.chars().all(|x|x.is_ascii_digit())).filter_map(|c|c.parse().ok()).collect();let legacy:Vec<i64>=roots.iter().copied().filter(|n|n.to_string().len()==4).collect();if !roots.iter().any(|n|n.to_string().len()==1){if let Some(next)=legacy.iter().max().map(|n|n+1000){if next.to_string().len()==4{return Ok(next.to_string())}}}}
 if parent.len()==4{let parent_of_parent:Option<String>=tx.query_row("SELECT parent_code FROM accounts WHERE code=?1",[parent],|r|r.get(0)).optional().map_err(|e|e.to_string())?;let children:Vec<i64>={let mut s=tx.prepare("SELECT code FROM accounts WHERE parent_code=?1").map_err(|e|e.to_string())?;let rows=s.query_map([parent],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;rows.filter_map(|r|r.ok()?.parse::<i64>().ok()).filter(|n|n.to_string().len()==4).collect()};if parent_of_parent.is_none(){if let Some(next)=children.iter().max().map(|n|n+100){if next.to_string().len()==4{return Ok(next.to_string())}}if let Ok(n)=parent.parse::<i64>(){let next=n+100;if next.to_string().len()==4{return Ok(next.to_string())}}}else{if let Some(next)=children.iter().max().map(|n|n+1){if next.to_string().len()==4{return Ok(next.to_string())}}if let Ok(n)=parent.parse::<i64>(){let next=n+1;if next.to_string().len()==4{return Ok(next.to_string())}}}}
 let segment=if parent.len()==4&&parent.ends_with("00"){100}else if parent.len()==4{4}else if parent.len()==2{2}else if parent.len()==1{1}else{2};let codes:Vec<String>=if parent.is_empty(){root_codes}else{let mut s=tx.prepare("SELECT code FROM accounts WHERE parent_code=?1").map_err(|e|e.to_string())?;s.query_map([parent],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};let suffixes:Vec<i64>=codes.iter().filter(|c|c.chars().all(|x|x.is_ascii_digit())&&c.starts_with(parent)).filter_map(|c|c.get(parent.len()..)?.parse().ok()).filter(|n:&i64|n.to_string().len()<=segment).collect();let next=suffixes.iter().max().copied().unwrap_or(0)+1;let suffix=format!("{next:0width$}",width=segment);if suffix.len()>segment||(parent.is_empty()&&next>9){return Err("No account codes remain at this level".into())}Ok(format!("{parent}{suffix}"))
}

#[tauri::command(rename="accounts:save")]
fn accounts_save(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<Account,String>{accounts_save_impl(value, &db)}
fn accounts_save_impl(value:serde_json::Value,db:&OfficeDb)->Result<Account,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let requested=json_string(&value,"code","").trim().to_owned();let before=if requested.is_empty(){None}else{load_account(&tx,&requested)?.map(|a|serde_json::to_value(a).unwrap())};let parent_raw=json_string(&value,"parentCode","").trim().to_owned();let proposed=serde_json::json!({"description":required(&json_string(&value,"description",""),"Description")?,"parentCode":if parent_raw.is_empty(){serde_json::Value::Null}else{serde_json::Value::String(parent_raw.clone())},"openingBalance":nonnegative(json_number(&value,"openingBalance",0.0),"Opening balance")?,"openingBalanceSide":json_string(&value,"openingBalanceSide","DEBIT").to_uppercase(),"phoneNo":json_string(&value,"phoneNo",""),"ntnNumber":json_string(&value,"ntnNumber",""),"mobileNo":json_string(&value,"mobileNo",""),"gstNo":json_string(&value,"gstNo",""),"address":json_string(&value,"address",""),"bankName":json_string(&value,"bankName",before.as_ref().and_then(|a|a["bankName"].as_str()).unwrap_or("")),"bankBranch":json_string(&value,"bankBranch",before.as_ref().and_then(|a|a["bankBranch"].as_str()).unwrap_or(""))});let merged=if value.get("__baseline").is_some(){merge_fields(before,value.get("__baseline"),proposed,&[("description",false),("parentCode",false),("openingBalance",true),("openingBalanceSide",false),("phoneNo",false),("ntnNumber",false),("mobileNo",false),("gstNo",false),("address",false),("bankName",false),("bankBranch",false)],"account")?}else{proposed};let description=required(merged["description"].as_str().unwrap_or(""),"Description")?;let parent=merged["parentCode"].as_str().filter(|s|!s.is_empty()).map(str::to_owned);let code=if requested.is_empty(){account_code_next(&tx,parent.as_deref().unwrap_or(""))?}else{requested};let side=merged["openingBalanceSide"].as_str().unwrap_or("DEBIT");if side!="DEBIT"&&side!="CREDIT"{return Err("Opening balance side must be debit or credit".into())}if parent.as_deref()==Some(code.as_str()){return Err("An account cannot be its own parent".into())}if let Some(p)=parent.as_deref(){if load_account(&tx,p)?.is_none(){return Err("Parent account does not exist".into())}let mut ancestor=Some(p.to_owned());while let Some(a)=ancestor{if a==code{return Err("An account cannot be placed beneath one of its descendants".into())}ancestor=load_account(&tx,&a)?.and_then(|x|x.parent_code)}}let balance=nonnegative(merged["openingBalance"].as_f64().unwrap_or(0.0),"Opening balance")?;let args=rusqlite::params![code,description,parent,balance,side,merged["phoneNo"].as_str().unwrap_or(""),merged["ntnNumber"].as_str().unwrap_or(""),merged["mobileNo"].as_str().unwrap_or(""),merged["gstNo"].as_str().unwrap_or(""),merged["address"].as_str().unwrap_or(""),merged["bankName"].as_str().unwrap_or(""),merged["bankBranch"].as_str().unwrap_or("")];let exists=load_account(&tx,&code)?.is_some();if exists{tx.execute("UPDATE accounts SET description=?2,parent_code=?3,opening_balance=?4,opening_balance_side=?5,phone_no=?6,ntn_number=?7,mobile_no=?8,gst_no=?9,address=?10,bank_name=?11,bank_branch=?12 WHERE code=?1",args).map_err(|e|e.to_string())?;audit(&tx,"ACCOUNT_UPDATE",&code)?}else{tx.execute("INSERT INTO accounts(code,description,parent_code,opening_balance,opening_balance_side,phone_no,ntn_number,mobile_no,gst_no,address,bank_name,bank_branch) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",args).map_err(|e|e.to_string())?;audit(&tx,"ACCOUNT_SAVE",&code)?}let result=load_account(&tx,&code)?.ok_or("Account save failed")?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="accounts:remove")]
fn accounts_remove(code:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{accounts_remove_impl(code, &db)}
fn accounts_remove_impl(code:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if tx.query_row("SELECT EXISTS(SELECT 1 FROM accounts WHERE parent_code=?1)",[&code],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Delete child accounts first".into())}if tx.query_row("SELECT EXISTS(SELECT 1 FROM cheques WHERE party=?1 OR bank_account_code=?1)",[&code],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("This account is assigned to a cheque and cannot be deleted".into())}if tx.execute("DELETE FROM accounts WHERE code=?1",[&code]).map_err(|e|e.to_string())?==0{return Err("Account does not exist".into())}audit(&tx,"ACCOUNT_DELETE",&code)?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename="items:category:save")]
fn items_save_category(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<Vec<ItemCategory>,String>{items_save_category_impl(value, &db)}
fn items_save_category_impl(value:serde_json::Value,db:&OfficeDb)->Result<Vec<ItemCategory>,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let name=required(&json_string(&value,"name",""),"Category")?;let description=json_string(&value,"description","").trim().to_owned();let original=json_string(&value,"originalName","").trim().to_owned();if name.len()>100{return Err("Category names must be 100 characters or fewer".into())}if description.len()>500{return Err("Category descriptions must be 500 characters or fewer".into())}if !original.is_empty()&&original.to_lowercase()!=name.to_lowercase(){if !tx.query_row("SELECT EXISTS(SELECT 1 FROM item_categories WHERE name=?1)",[&original],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Category does not exist".into())}tx.execute("INSERT OR IGNORE INTO item_categories(name,description) VALUES(?1,?2)",rusqlite::params![name,description]).map_err(|e|e.to_string())?;tx.execute("UPDATE items SET category=?1 WHERE category=?2",rusqlite::params![name,original]).map_err(|e|e.to_string())?;tx.execute("INSERT OR IGNORE INTO item_category_assignments(item_code,category) SELECT item_code,?1 FROM item_category_assignments WHERE category=?2",rusqlite::params![name,original]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_category_assignments WHERE category=?1",[&original]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_categories WHERE name=?1",[&original]).map_err(|e|e.to_string())?;tx.execute("UPDATE item_categories SET description=?1 WHERE name=?2",rusqlite::params![description,name]).map_err(|e|e.to_string())?;}else{tx.execute("INSERT INTO item_categories(name,description) VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET description=excluded.description",rusqlite::params![name,description]).map_err(|e|e.to_string())?;}audit(&tx,if original.is_empty(){"ITEM_CATEGORY_SAVE"}else{"ITEM_CATEGORY_UPDATE"},&name)?;let result=item_categories(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:attribute:add")]
fn items_add_attribute(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_add_attribute_impl(value, &db)}
fn items_add_attribute_impl(value:serde_json::Value,db:&OfficeDb)->Result<ItemAttributes,String>{let kind=json_string(&value,"kind","").to_lowercase();let name=required(&json_string(&value,"value",""),if kind=="brand"{"Brand"}else if kind=="unit"{"Unit"}else{"Category"})?;if name.len()>100{return Err("Brand, category, and unit names must be 100 characters or fewer".into())}if kind!="brand"&&kind!="category"&&kind!="unit"{return Err("Choose a brand, category, or unit field".into())}let table=if kind=="brand"{"item_brands"}else if kind=="category"{"item_categories"}else{"item_units"};let action=if kind=="brand"{"ITEM_BRAND_SAVE"}else if kind=="category"{"ITEM_CATEGORY_SAVE"}else{"ITEM_UNIT_SAVE"};let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if tx.execute(&format!("INSERT OR IGNORE INTO {table}(name) VALUES(?1)"),[&name]).map_err(|e|e.to_string())?!=0{audit(&tx,action,&name)?}let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:brand:rename")]
fn items_rename_brand(old_name:String,new_name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_rename_brand_impl(old_name,new_name,&db)}
fn items_rename_brand_impl(old_name:String,new_name:String,db:&OfficeDb)->Result<ItemAttributes,String>{let old=required(&old_name,"Brand")?;let next=required(&new_name,"Brand")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if old.to_lowercase()==next.to_lowercase(){let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;return Ok(result)}if next.len()>100{return Err("Brand names must be 100 characters or fewer".into())}if !tx.query_row("SELECT EXISTS(SELECT 1 FROM item_brands WHERE name=?1)",[&old],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Brand does not exist".into())}tx.execute("INSERT OR IGNORE INTO item_brands(name) VALUES(?1)",[&next]).map_err(|e|e.to_string())?;tx.execute("UPDATE items SET brand=?1 WHERE brand=?2",rusqlite::params![next,old]).map_err(|e|e.to_string())?;tx.execute("INSERT OR IGNORE INTO item_brand_assignments(item_code,brand) SELECT item_code,?1 FROM item_brand_assignments WHERE brand=?2",rusqlite::params![next,old]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_brand_assignments WHERE brand=?1",[&old]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_brands WHERE name=?1",[&old]).map_err(|e|e.to_string())?;audit(&tx,"ITEM_BRAND_RENAME",&format!("{old} → {next}"))?;let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:brand:delete")]
fn items_delete_brand(name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemBrandDeletion,String>{items_delete_brand_impl(name, &db)}
fn items_delete_brand_impl(name:String,db:&OfficeDb)->Result<ItemBrandDeletion,String>{let name=required(&name,"Brand")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let usage=item_brand_usage(&tx,&name)?;if tx.execute("DELETE FROM item_brands WHERE name=?1",[&name]).map_err(|e|e.to_string())?==0{return Err("Brand does not exist".into())}audit(&tx,"ITEM_BRAND_DELETE",&name)?;let attributes=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(ItemBrandDeletion{attributes,usage})}
#[tauri::command(rename="items:category:rename")]
fn items_rename_category(old_name:String,new_name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_rename_category_impl(old_name, new_name, &db)}
fn items_rename_category_impl(old_name:String,new_name:String,db:&OfficeDb)->Result<ItemAttributes,String>{let old=required(&old_name,"Category")?;let next=required(&new_name,"Category")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if old.to_lowercase()==next.to_lowercase(){let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;return Ok(result)}if next.len()>100{return Err("Category names must be 100 characters or fewer".into())}if !tx.query_row("SELECT EXISTS(SELECT 1 FROM item_categories WHERE name=?1)",[&old],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Category does not exist".into())}tx.execute("INSERT OR IGNORE INTO item_categories(name) VALUES(?1)",[&next]).map_err(|e|e.to_string())?;tx.execute("UPDATE items SET category=?1 WHERE category=?2",rusqlite::params![next,old]).map_err(|e|e.to_string())?;tx.execute("INSERT OR IGNORE INTO item_category_assignments(item_code,category) SELECT item_code,?1 FROM item_category_assignments WHERE category=?2",rusqlite::params![next,old]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_category_assignments WHERE category=?1",[&old]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_categories WHERE name=?1",[&old]).map_err(|e|e.to_string())?;audit(&tx,"ITEM_CATEGORY_RENAME",&format!("{old} → {next}"))?;let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:category:delete")]
fn items_delete_category(name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_delete_category_impl(name, &db)}
fn items_delete_category_impl(name:String,db:&OfficeDb)->Result<ItemAttributes,String>{let name=required(&name,"Category")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if tx.query_row("SELECT EXISTS(SELECT 1 FROM item_category_assignments WHERE category=?1)",[&name],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Remove this category from items before deleting it".into())}if tx.execute("DELETE FROM item_categories WHERE name=?1",[&name]).map_err(|e|e.to_string())?==0{return Err("Category does not exist".into())}audit(&tx,"ITEM_CATEGORY_DELETE",&name)?;let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:unit:rename")]
fn items_rename_unit(old_name:String,new_name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_rename_unit_impl(old_name,new_name,&db)}
fn items_rename_unit_impl(old_name:String,new_name:String,db:&OfficeDb)->Result<ItemAttributes,String>{let old=required(&old_name,"Unit")?;let next=required(&new_name,"Unit")?;if next.len()>100{return Err("Unit names must be 100 characters or fewer".into())}let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if !tx.query_row("SELECT EXISTS(SELECT 1 FROM item_units WHERE name=?1)",[&old],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Unit does not exist".into())}if old.to_lowercase()!=next.to_lowercase(){tx.execute("INSERT OR IGNORE INTO item_units(name) VALUES(?1)",[&next]).map_err(|e|e.to_string())?;tx.execute("UPDATE items SET unit=?1 WHERE unit=?2",rusqlite::params![next,old]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_units WHERE name=?1",[&old]).map_err(|e|e.to_string())?;audit(&tx,"ITEM_UNIT_RENAME",&format!("{old} → {next}"))?}let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:unit:delete")]
fn items_delete_unit(name:String,db:tauri::State<'_,OfficeDb>)->Result<ItemAttributes,String>{items_delete_unit_impl(name,&db)}
fn items_delete_unit_impl(name:String,db:&OfficeDb)->Result<ItemAttributes,String>{let name=required(&name,"Unit")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE unit=?1)",[&name],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Change this unit on items before deleting it".into())}if tx.execute("DELETE FROM item_units WHERE name=?1",[&name]).map_err(|e|e.to_string())?==0{return Err("Unit does not exist".into())}audit(&tx,"ITEM_UNIT_DELETE",&name)?;let result=item_attributes(&tx)?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:save")]
fn items_save(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<Item,String>{items_save_impl(value, &db)}
fn items_save_impl(value:serde_json::Value,db:&OfficeDb)->Result<Item,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let code=required(&json_string(&value,"code",""),"Item code")?;let description=required(&json_string(&value,"description",""),"Description")?;let unit={let u=json_string(&value,"unit","Unit").trim().to_owned();if u.is_empty(){"Unit".to_owned()}else{u}};let item_rate=nonnegative(json_number(&value,"itemRate",json_number(&value,"saleRate",0.0)),"Item rate")?;let sale_rate=nonnegative(json_number(&value,"saleRate",0.0),"Sale rate")?;let purchase_rate=nonnegative(json_number(&value,"purchaseRate",0.0),"Purchase rate")?;let exists=item_by_code(&tx,&code)?;let brands=value.get("brands").and_then(|a|a.as_array()).cloned().unwrap_or_default().into_iter().map(|x|required(x.as_str().unwrap_or(""),"Brand")).collect::<Result<Vec<_>,_>>()?;let cats=value.get("categories").and_then(|a|a.as_array()).cloned().unwrap_or_default().into_iter().map(|x|required(x.as_str().unwrap_or(""),"Category")).collect::<Result<Vec<_>,_>>()?;let mut brands=brands;brands.sort_by(|a,b|a.to_lowercase().cmp(&b.to_lowercase()));brands.dedup();let mut cats=cats;cats.sort_by(|a,b|a.to_lowercase().cmp(&b.to_lowercase()));cats.dedup();let proposed=serde_json::json!({"description":description,"unit":unit,"itemRate":item_rate,"saleRate":sale_rate,"purchaseRate":purchase_rate,"brands":brands,"categories":cats});let merged=if value.get("__baseline").is_some(){merge_fields(exists.as_ref().map(serde_json::to_value).transpose().map_err(|e|e.to_string())?,value.get("__baseline"),proposed,&[("description",false),("unit",false),("itemRate",true),("saleRate",true),("purchaseRate",true),("brands",false),("categories",false)],"item")?}else{proposed};let brands:Vec<String>=serde_json::from_value(merged["brands"].clone()).map_err(|e|e.to_string())?;let cats:Vec<String>=serde_json::from_value(merged["categories"].clone()).map_err(|e|e.to_string())?;let quantity=json_number(&value,"quantityToAdd",0.0);let quantity=if value.get("quantityToAdd").is_none_or(|x|x.is_null()||x.as_str()==Some("")){0.0}else{nonnegative(quantity,"Quantity to add")?};let location=if quantity>0.0{known_location(&tx,&json_string(&value,"location",""),"Location")?}else{String::new()};if exists.is_some(){tx.execute("UPDATE items SET description=?1,unit=?2,item_rate=?3,sale_rate=?4,purchase_rate=?5,brand='',category='' WHERE code=?6",rusqlite::params![merged["description"].as_str().unwrap_or(""),merged["unit"].as_str().unwrap_or("Unit"),merged["itemRate"].as_f64().unwrap_or(0.0),merged["saleRate"].as_f64().unwrap_or(0.0),merged["purchaseRate"].as_f64().unwrap_or(0.0),code]).map_err(|e|e.to_string())?;audit(&tx,"ITEM_UPDATE",&code)?}else{tx.execute("INSERT INTO items(code,description,unit,item_rate,sale_rate,purchase_rate,brand,category) VALUES(?1,?2,?3,?4,?5,?6,'','')",rusqlite::params![code,description,unit,item_rate,sale_rate,purchase_rate]).map_err(|e|e.to_string())?;audit(&tx,"ITEM_SAVE",&code)?}for b in &brands{tx.execute("INSERT OR IGNORE INTO item_brands(name) VALUES(?1)",[b]).map_err(|e|e.to_string())?;}for cat in &cats{tx.execute("INSERT OR IGNORE INTO item_categories(name) VALUES(?1)",[cat]).map_err(|e|e.to_string())?;}tx.execute("DELETE FROM item_brand_assignments WHERE item_code=?1",[&code]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM item_category_assignments WHERE item_code=?1",[&code]).map_err(|e|e.to_string())?;for b in &brands{tx.execute("INSERT INTO item_brand_assignments(item_code,brand) VALUES(?1,?2)",rusqlite::params![code,b]).map_err(|e|e.to_string())?;}for cat in &cats{tx.execute("INSERT INTO item_category_assignments(item_code,category) VALUES(?1,?2)",rusqlite::params![code,cat]).map_err(|e|e.to_string())?;}if quantity>0.0{let rate=merged["purchaseRate"].as_f64().unwrap_or(0.0);let date:String=tx.query_row("SELECT date('now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,'OPENING','OPENING',?2,?3,?4,?5,?6)",rusqlite::params![date,code,location,quantity,rate,quantity*rate]).map_err(|e|e.to_string())?;audit(&tx,"OPENING_BALANCE_SAVE",&format!("{code} · {location} · {quantity}"))?}let result=item_by_code(&tx,&code)?.ok_or("Item save failed")?;tx.commit().map_err(|e|e.to_string())?;Ok(result)}
#[tauri::command(rename="items:remove")]
fn items_remove(code:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{items_remove_impl(code, &db)}
fn items_remove_impl(code:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let lines:i64=tx.query_row("SELECT COUNT(*) FROM challan_lines WHERE item_code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?;let movements:i64=tx.query_row("SELECT COUNT(*) FROM stock_movements WHERE item_code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?;let transfers:i64=tx.query_row("SELECT COUNT(*) FROM stock_transfers WHERE item_code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?;let pending:i64=tx.query_row("SELECT COUNT(*) FROM pending_goods WHERE item_code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?;let refs=[("challan line",lines),("stock movement",movements),("stock transfer",transfers),("pending goods entry",pending)];let used:Vec<String>=refs.iter().filter(|(_,n)|*n>0).map(|(label,n)|format!("{n} {label}{}",if *n==1{""}else{"s"})).collect();if !used.is_empty(){return Err(format!("Cannot delete item {code}: it is still referenced by {}. Remove or reassign those records first; linked transaction history must be cleared before the item can be deleted.",used.join(", ")))}if tx.execute("DELETE FROM items WHERE code=?1",[&code]).map_err(|e|e.to_string())?==0{return Err("Item does not exist".into())}audit(&tx,"ITEM_DELETE",&code)?;tx.commit().map_err(|e|e.to_string())}


#[derive(serde::Deserialize)]#[serde(rename_all="camelCase")]struct LocationInput{name:String,original_name:Option<String>}
#[derive(serde::Deserialize)]#[serde(rename_all="camelCase")]struct OpeningInput{id:Option<i64>,item_code:String,location:String,quantity:f64,date:String,rate:f64}
#[derive(serde::Deserialize)]#[serde(rename_all="camelCase")]struct TransferInput{item_code:String,from_location:String,to_location:String,quantity:f64,#[serde(default)]brand:String,#[serde(default)]category:String}
#[derive(serde::Deserialize)]#[serde(rename_all="camelCase")]struct TransferUpdateInput{transfer_id:String,item_code:String,from_location:String,to_location:String,quantity:f64,#[serde(default)]brand:String,#[serde(default)]category:String}
#[derive(Serialize)]#[serde(rename_all="camelCase")]struct OpeningSaved{item_code:String,location:String,quantity:f64,rate:f64,amount:f64}
#[derive(Serialize)]#[serde(rename_all="camelCase")]struct TransferSaved{transfer_id:String,date:String,item_code:String,from_location:String,to_location:String,quantity:f64,brand:String,category:String}
#[derive(Serialize)]#[serde(rename_all="camelCase")]struct PendingGood{id:i64,party_name:String,brand:String,category:String,item_code:String,item_name:String,quantity:f64}
#[derive(Deserialize)]#[serde(rename_all="camelCase")]struct PendingGoodInput{id:Option<i64>,party_name:String,brand:String,category:String,item_code:String,quantity:f64}

fn pending_good_by_id(conn:&Connection,id:i64)->Result<Option<PendingGood>,String>{
  conn.query_row("SELECT pg.id,pg.party_name,pg.brand,pg.category,pg.item_code,COALESCE(i.description,''),pg.quantity FROM pending_goods pg LEFT JOIN items i ON i.code=pg.item_code WHERE pg.id=?1",[id],|r|Ok(PendingGood{id:r.get(0)?,party_name:r.get(1)?,brand:r.get(2)?,category:r.get(3)?,item_code:r.get(4)?,item_name:r.get(5)?,quantity:r.get(6)?})).optional().map_err(|e|e.to_string())
}
fn pending_goods_list(conn:&Connection)->Result<Vec<PendingGood>,String>{
  let mut s=conn.prepare("SELECT pg.id,pg.party_name,pg.brand,pg.category,pg.item_code,COALESCE(i.description,''),pg.quantity FROM pending_goods pg LEFT JOIN items i ON i.code=pg.item_code ORDER BY pg.id DESC").map_err(|e|e.to_string())?;
  let rows=s.query_map([],|r|Ok(PendingGood{id:r.get(0)?,party_name:r.get(1)?,brand:r.get(2)?,category:r.get(3)?,item_code:r.get(4)?,item_name:r.get(5)?,quantity:r.get(6)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
  Ok(rows)
}
fn pending_goods_movement(tx:&rusqlite::Transaction<'_>,id:i64,item_code:&str,quantity:f64,brand:&str,category:&str)->Result<(),String>{
  let date:String=tx.query_row("SELECT date('now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;
  let document=format!("PENDING-{id}");
  tx.execute("DELETE FROM stock_movements WHERE document=?1 AND type='PENDING GOODS'",[&document]).map_err(|e|e.to_string())?;
  let lots={let mut s=tx.prepare("SELECT location,SUM(quantity) FROM stock_movements WHERE item_code=?1 AND TRIM(location)<>'' GROUP BY location HAVING SUM(quantity)>0.0000001 ORDER BY SUM(quantity) DESC,location COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([item_code],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
  let available:f64=lots.iter().map(|(_,qty)|*qty).sum();
  if available+0.0000001<quantity{return Err(format!("Insufficient stock for {item_code}: available {available}, requested {quantity}"))}
  let mut remaining=quantity;
  for (location,available_at) in lots{
    if remaining<=0.0000001{break;}
    let take=remaining.min(available_at);
    tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount,brand,category) VALUES(?1,?2,'PENDING GOODS',?3,?4,?5,0,0,?6,?7)",rusqlite::params![date,document,item_code,location,-take,brand,category]).map_err(|e|e.to_string())?;
    remaining-=take;
  }
  Ok(())
}
#[tauri::command(rename="pendingGoods:list")]
fn pending_goods_list_command(db:tauri::State<'_,OfficeDb>)->Result<Vec<PendingGood>,String>{let c=db.0.lock().map_err(|e|e.to_string())?;pending_goods_list(&c)}
#[tauri::command(rename="pendingGoods:save")]
fn pending_goods_save(value:PendingGoodInput,db:tauri::State<'_,OfficeDb>)->Result<PendingGood,String>{pending_goods_save_impl(value,&db)}
fn pending_goods_save_impl(value:PendingGoodInput,db:&OfficeDb)->Result<PendingGood,String>{
  let party=required(&value.party_name,"Party name")?;
  if party.chars().count()>120{return Err("Party name must be 120 characters or fewer".into())}
  let brand=required(&value.brand,"Brand")?;
  let category=required(&value.category,"Category")?;
  let item=required(&value.item_code,"Item")?;
  let quantity=positive(value.quantity,"Quantity")?;
  let mut c=db.0.lock().map_err(|e|e.to_string())?;
  let tx=c.transaction().map_err(|e|e.to_string())?;
  let found:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE code=?1)",[&item],|r|r.get(0)).map_err(|e|e.to_string())?;
  if !found{return Err(format!("Unknown item: {item}"))}
  let brand_matches:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM item_brand_assignments WHERE item_code=?1 AND brand=?2)",rusqlite::params![item,brand],|r|r.get(0)).map_err(|e|e.to_string())?;
  if !brand_matches{return Err(format!("Item {item} is not assigned to brand {brand}"))}
  let category_matches:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM item_category_assignments WHERE item_code=?1 AND category=?2)",rusqlite::params![item,category],|r|r.get(0)).map_err(|e|e.to_string())?;
  if !category_matches{return Err(format!("Item {item} is not assigned to category {category}"))}
  let id=if let Some(id)=value.id.filter(|id|*id>0){
    let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM pending_goods WHERE id=?1)",[id],|r|r.get(0)).map_err(|e|e.to_string())?;
    if !exists{return Err("Pending goods entry does not exist".into())}
    tx.execute("UPDATE pending_goods SET party_name=?1,brand=?2,category=?3,item_code=?4,quantity=?5 WHERE id=?6",rusqlite::params![party,brand,category,item,quantity,id]).map_err(|e|e.to_string())?;
    pending_goods_movement(&tx,id,&item,quantity,&brand,&category)?;
    audit(&tx,"PENDING_GOODS_UPDATE",&format!("{id} · {party} · {item} · {quantity}"))?;
    id
  }else{
    let date:String=tx.query_row("SELECT date('now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;
    tx.execute("INSERT INTO pending_goods(party_name,brand,category,item_code,quantity,created_at) VALUES(?1,?2,?3,?4,?5,?6)",rusqlite::params![party,brand,category,item,quantity,date]).map_err(|e|e.to_string())?;
    let id=tx.last_insert_rowid();
    pending_goods_movement(&tx,id,&item,quantity,&brand,&category)?;
    audit(&tx,"PENDING_GOODS_SAVE",&format!("{id} · {party} · {item} · {quantity}"))?;
    id
  };
  let result=pending_good_by_id(&tx,id)?.ok_or("Pending goods save failed")?;
  tx.commit().map_err(|e|e.to_string())?;
  Ok(result)
}
#[tauri::command(rename="pendingGoods:remove")]
fn pending_goods_remove(id:i64,db:tauri::State<'_,OfficeDb>)->Result<(),String>{pending_goods_remove_impl(id,&db)}
fn pending_goods_remove_impl(id:i64,db:&OfficeDb)->Result<(),String>{
  if id<=0{return Err("Pending goods ID is invalid".into())}
  let mut c=db.0.lock().map_err(|e|e.to_string())?;
  let tx=c.transaction().map_err(|e|e.to_string())?;
  let row:Option<(String,String,f64)>=tx.query_row("SELECT party_name,item_code,quantity FROM pending_goods WHERE id=?1",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;
  let(party,item,quantity)=row.ok_or("Pending goods entry does not exist")?;
  let document=format!("PENDING-{id}");
  tx.execute("DELETE FROM stock_movements WHERE document=?1 AND type='PENDING GOODS'",[&document]).map_err(|e|e.to_string())?;
  tx.execute("DELETE FROM pending_goods WHERE id=?1",[id]).map_err(|e|e.to_string())?;
  audit(&tx,"PENDING_GOODS_DELETE",&format!("{id} · {party} · {item} · {quantity}"))?;
  tx.commit().map_err(|e|e.to_string())
}

#[tauri::command(rename="ids:next")]
fn ids_next(entity:String,db:tauri::State<'_,OfficeDb>)->Result<String,String>{ids_next_impl(entity,&db)}
fn ids_next_impl(entity:String,db:&OfficeDb)->Result<String,String>{
 let specs=[("account","accounts","code","ACC"),("item","items","code","ITM"),("purchaseChallan","challans","number","PUR"),("saleChallan","challans","number","SAL"),("cheque","cheques","number","CHQ"),("transfer","stock_transfers","transfer_id","TRF"),("voucher","vouchers","number","VCH")];let (table,col,prefix)=specs.iter().find(|x|x.0==entity).map(|x|(x.1,x.2,x.3)).ok_or("Unknown ID type")?;let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let mut q=tx.prepare(&format!("SELECT {col} FROM {table} WHERE {col} LIKE ?1")).map_err(|e|e.to_string())?;let ids=q.query_map([format!("{prefix}-%")],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;drop(q);let max=ids.iter().filter_map(|s|s.strip_prefix(&format!("{prefix}-"))?.parse::<i64>().ok()).max().unwrap_or(0);let next=max+1;tx.execute("INSERT INTO id_sequences(entity,last_number) VALUES(?1,?2) ON CONFLICT(entity) DO UPDATE SET last_number=excluded.last_number",rusqlite::params![entity,next]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;Ok(format!("{prefix}-{next:05}"))
}

#[tauri::command(rename="company:path-for-file")]
async fn company_path_for_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let selected = app.dialog().file().set_title("Choose company logo").add_filter("Image", &["png", "jpg", "jpeg", "webp"]).blocking_pick_file();
    selected.map(|p| p.into_path().map(|v| v.to_string_lossy().into_owned())).transpose().map_err(|e| e.to_string())
  }).await.map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct ReportCriteria { from:String, to:String, filter:String, party:String, #[serde(default)] account:String, item:String, location:String, brand:String, category:String }
fn report_contains(haystack:&str, needle:&str)->bool { needle.trim().is_empty() || haystack.to_lowercase().contains(&needle.trim().to_lowercase()) }

struct YearlyAccount { code:String, description:String, parent_code:Option<String>, opening_balance:f64, opening_balance_side:String, account_type:String, party_type:String }
fn yearly_month_end(year:i32, month:u32)->String {
  let leap=(year%4==0&&year%100!=0)||year%400==0;
  let days=match month {1|3|5|7|8|10|12=>31,4|6|9|11=>30,2=>if leap{29}else{28},_=>30};
  format!("{year:04}-{month:02}-{days:02}")
}
fn yearly_month_has_data(conn:&Connection, year:i32, month:u32)->Result<bool,String> {
  let prefix=format!("{year:04}-{month:02}");
  let has=conn.query_row("SELECT EXISTS(SELECT 1 FROM vouchers WHERE substr(date,1,7)=?1) OR EXISTS(SELECT 1 FROM challans WHERE substr(date,1,7)=?1) OR EXISTS(SELECT 1 FROM stock_movements WHERE substr(date,1,7)=?1) OR EXISTS(SELECT 1 FROM cheques WHERE substr(COALESCE(cleared_date,''),1,7)=?1 OR substr(COALESCE(cheque_date,''),1,7)=?1)",[&prefix],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?;
  Ok(has)
}
fn yearly_account_balance_as_of(conn:&Connection, account:&YearlyAccount, as_of:&str, purchase_code:Option<&str>, sales_code:Option<&str>)->Result<f64,String> {
  let opening=if account.opening_balance_side=="CREDIT"{-account.opening_balance}else{account.opening_balance};
  let vouchers:f64=conn.query_row("SELECT COALESCE(SUM(vl.debit-vl.credit),0) FROM voucher_lines vl JOIN vouchers v ON v.number=vl.voucher_number WHERE vl.account_code=?1 AND v.date<=?2",rusqlite::params![&account.code,as_of],|r|r.get(0)).map_err(|e|e.to_string())?;
  let purchase_moves:f64=if purchase_code==Some(account.code.as_str()){conn.query_row("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='PURCHASE' AND COALESCE(voucher_number,'')='' AND date<=?1",[as_of],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
  let sales_moves:f64=if sales_code==Some(account.code.as_str()){-conn.query_row::<f64,_,_>("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='SALE' AND COALESCE(voucher_number,'')='' AND date<=?1",[as_of],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
  let party_moves:f64=conn.query_row("SELECT COALESCE(SUM(CASE WHEN type='PURCHASE' THEN -total ELSE total END),0) FROM challans WHERE party=?1 AND COALESCE(voucher_number,'')='' AND date<=?2",rusqlite::params![&account.code,as_of],|r|r.get(0)).map_err(|e|e.to_string())?;
  let cheque_moves:f64=conn.query_row("SELECT COALESCE(SUM(CASE WHEN direction='PAYMENT' AND party=?1 THEN amount WHEN direction='RECEIPT' AND party=?1 THEN -amount WHEN direction='PAYMENT' AND bank_account_code=?1 THEN -amount WHEN direction='RECEIPT' AND bank_account_code=?1 THEN amount ELSE 0 END),0) FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>'' AND cleared_date<=?2 AND (party=?1 OR bank_account_code=?1)",rusqlite::params![&account.code,as_of],|r|r.get(0)).map_err(|e|e.to_string())?;
  Ok(opening+vouchers+purchase_moves+sales_moves+party_moves+cheque_moves)
}
fn yearly_account_kind(accounts:&[YearlyAccount], by_code:&HashMap<String,usize>, index:usize, sales_parties:&HashSet<String>, purchase_parties:&HashSet<String>)->(i8,bool) {
  let account=&accounts[index];
  let own=account.description.trim().to_lowercase();
  let mut path=Vec::<String>::new();let mut party_group=false;let mut current=Some(index);let mut guard=0;
  while let Some(i)=current {if guard>32{break;}guard+=1;let a=&accounts[i];let label=a.description.trim().to_lowercase();if label=="party"||label=="parties"{party_group=true;}path.push(label);current=a.parent_code.as_ref().and_then(|p|by_code.get(p)).copied();}
  let path_text=path.join(" ");
  let meta=format!("{} {} {}",path_text,account.account_type.to_lowercase(),account.party_type.to_lowercase());
  let receivable=["receiv","reciev","debtor","customer"].iter().any(|term|meta.contains(term))||own=="ar"||own=="a/r"||meta.contains("a/r");
  let payable=["payable","creditor","supplier","vender","vendor"].iter().any(|term|meta.contains(term))||own=="ap"||own=="a/p"||meta.contains("a/p");
  let code=account.code.trim().to_uppercase();
  if receivable{return (1,party_group)}
  if payable{return (-1,party_group)}
  if code.starts_with("CUS")||code.starts_with("CUST"){return (1,party_group)}
  if code.starts_with("SUP")||code.starts_with("VEND")||code.starts_with("VEN"){return (-1,party_group)}
  if party_group {
    let party_type=account.party_type.trim().to_lowercase();let account_type=account.account_type.trim().to_uppercase();
    if party_type.contains("customer")||account_type=="ASSET"{return (1,party_group)}
    if party_type.contains("supplier")||party_type.contains("vendor")||account_type=="LIABILITY"{return (-1,party_group)}
    let is_sale=sales_parties.contains(&account.code);let is_purchase=purchase_parties.contains(&account.code);
    if is_sale&&!is_purchase{return (1,party_group)}
    if is_purchase&&!is_sale{return (-1,party_group)}
  }
  (0,party_group)
}
fn yearly_stock_by_brand_as_of(conn:&Connection, as_of:&str)->Result<Vec<(String,f64,f64)>,String> {
  struct Lot { qty:f64, cost:f64, brand:String }
  let mut q=conn.prepare("SELECT m.date,m.id,m.document,m.type,m.item_code,m.location,m.quantity,m.rate,m.brand,m.category,COALESCE((SELECT cl.purchase_rate FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.rate FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.brand FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),''),COALESCE((SELECT cl.category FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),''),COALESCE(i.purchase_rate,0),(SELECT brand FROM item_brand_assignments WHERE item_code=m.item_code ORDER BY brand COLLATE NOCASE LIMIT 1) FROM stock_movements m LEFT JOIN items i ON i.code=m.item_code WHERE m.date<=?1 ORDER BY m.date,m.id").map_err(|e|e.to_string())?;
  let moves=q.query_map([as_of],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,String>(8)?,r.get::<_,String>(9)?,r.get::<_,f64>(10)?,r.get::<_,f64>(11)?,r.get::<_,String>(12)?,r.get::<_,String>(13)?,r.get::<_,f64>(14)?,r.get::<_,Option<String>>(15)?.unwrap_or_default()))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
  let mut queues=HashMap::<String,Vec<Lot>>::new();let mut transfers=HashMap::<String,f64>::new();
  for m in &moves {let key=format!("{}\0{}",m.4,m.5);if m.6>0.0 {let tk=format!("{}\0{}",m.2,m.4);let raw=if m.7>0.0{m.7}else if m.3=="TRANSFER IN"{transfers.get(&tk).copied().unwrap_or(m.14)}else if m.10>0.0{m.10}else if m.11>0.0{m.11}else{m.14};let brand=if !m.12.trim().is_empty(){m.12.trim().to_owned()}else if !m.8.trim().is_empty(){m.8.trim().to_owned()}else{m.15.trim().to_owned()};queues.entry(key).or_default().push(Lot{qty:m.6,cost:raw,brand});}else if m.6<0.0&&(m.3=="SALE"||m.3=="TRANSFER OUT"){let mut left=m.6.abs();let mut used=0.0;let mut amount=0.0;if let Some(queue)=queues.get_mut(&key){for lot in queue.iter_mut(){let n=left.min(lot.qty);if n<=1e-8{break;}lot.qty-=n;left-=n;used+=n;amount+=n*lot.cost;if left<=1e-8{break;}}}if m.3=="TRANSFER OUT"&&used>1e-8{transfers.insert(format!("{}\0{}",m.2,m.4),amount/used);}}}
  let mut brand_totals=HashMap::<String,(f64,f64)>::new();for lots in queues.values(){for lot in lots{if lot.qty>1e-8{let total=brand_totals.entry(lot.brand.trim().to_owned()).or_default();total.0+=lot.qty;total.1+=lot.qty*lot.cost;}}}
  let mut result=brand_totals.into_iter().map(|(brand,(quantity,amount))|(brand,quantity,amount)).collect::<Vec<_>>();result.sort_by(|a,b|a.0.to_lowercase().cmp(&b.0.to_lowercase()));Ok(result)
}
fn reports_run_impl(name:&str, criteria:ReportCriteria, db:&OfficeDb)->Result<serde_json::Value,String>{
  let conn=db.0.lock().map_err(|e|e.to_string())?;
  let mut rows=Vec::<serde_json::Value>::new();
  let columns:Vec<&str>=match name {
    "Party Wise Item Detail"=>vec!["Party","Brand","Category","Item","Type","Ref #","Date","Quantity","Rate list","Discount %","Amount"],
    "Aging Report"=>vec!["Party","Total","Paid","Remaining"],
    "Account Activity Summary"=>vec!["A/C Code","Description","Balance","Last Payment Date","Last Payment Amount","Last Sale/Purchase Ref #","Last Sale/Purchase Date","Last Sale/Purchase Amount"],
    "Party Ledger"=>vec!["Date","Party","Document No.","Description","Cheque number","Cheque date","Debit","Credit","Balance"],
    "Parchi Statement"=>vec!["Date","Description","S/P #","Amount","Cheque #","Cheque date"],
    "Stock Ledger"=>{let mut c=vec!["Date","Document No."];if criteria.brand.is_empty(){c.push("Brand")}if criteria.category.is_empty(){c.push("Category")}c.extend(["Item","Location","Quantity In","Quantity Out","Final Quantity"]);if criteria.party.is_empty(){c.push("Party")}c.push("Rate");c},
    "Stock Ledger Item Wise"=>{let mut c=vec![];if criteria.brand.is_empty(){c.push("Brand")}if criteria.category.is_empty(){c.push("Category")}c.extend(["Item Code","Description","Type","Document No.","Location","Balance Qty","Cost Price","Rate List","Discount %","Amount"]);c},
    "Stock Valuation Summary"=>vec!["Brand","Category","Item","Rate list","Location","Quantity","Cost","Amount","Discount %"],
    "Sales Profitability Report"=>vec!["Date","Ref #","Purchase amount","Sale amount","Profit","Profit %"],
    "Yearly Report"=>vec!["Month","Total","Monthly"],
    _=>return Err("This report is using the compatibility report builder".into()),
  };
  if name=="Yearly Report" {
    let month_source=if !criteria.from.trim().is_empty(){criteria.from.trim().to_owned()}else if !criteria.to.trim().is_empty(){criteria.to.trim().to_owned()}else{conn.query_row("SELECT strftime('%Y-%m','now','localtime')",[],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?};
    let mut parts=month_source.split('-');
    let year:i32=parts.next().and_then(|v|v.parse().ok()).ok_or("Report month is invalid")?;
    let selected_month:u32=parts.next().and_then(|v|v.parse().ok()).ok_or("Report month is invalid")?;
    if !(1..=12).contains(&selected_month){return Err("Report month is invalid".into())}
    let accounts={let mut q=conn.prepare("SELECT code,description,parent_code,opening_balance,opening_balance_side,account_type,party_type FROM accounts ORDER BY rowid").map_err(|e|e.to_string())?;q.query_map([],|r|Ok(YearlyAccount{code:r.get(0)?,description:r.get(1)?,parent_code:r.get(2)?,opening_balance:r.get(3)?,opening_balance_side:r.get(4)?,account_type:r.get(5)?,party_type:r.get(6)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
    let by_code:HashMap<String,usize>=accounts.iter().enumerate().map(|(i,a)|(a.code.clone(),i)).collect();
    let sales_parties={let mut s=HashSet::new();let mut q=conn.prepare("SELECT DISTINCT party FROM challans WHERE type='SALE'").map_err(|e|e.to_string())?;let values=q.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;for value in values{s.insert(value);}s};
    let purchase_parties={let mut s=HashSet::new();let mut q=conn.prepare("SELECT DISTINCT party FROM challans WHERE type='PURCHASE'").map_err(|e|e.to_string())?;let values=q.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;for value in values{s.insert(value);}s};
    let kinds:Vec<(i8,bool)>=accounts.iter().enumerate().map(|(i,_)|yearly_account_kind(&accounts,&by_code,i,&sales_parties,&purchase_parties)).collect();
    let purchase_code:Option<String>=conn.query_row("SELECT code FROM accounts WHERE description LIKE '%purchase%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
    let sales_code:Option<String>=conn.query_row("SELECT code FROM accounts WHERE description LIKE '%sales%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
    let months=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    let mut previous_net=0.0;let mut previous_has_data=false;let mut monthly_total=0.0;
    for month in 1..=12u32 {
      let as_of=yearly_month_end(year,month);
      let has_data=yearly_month_has_data(&conn,year,month)?;
      let mut receivable=0.0;let mut payable=0.0;
      for (index,account) in accounts.iter().enumerate(){let (kind,party_group)=kinds[index];if kind==0&&!party_group{continue;}let balance=yearly_account_balance_as_of(&conn,account,&as_of,purchase_code.as_deref(),sales_code.as_deref())?;if kind==1{receivable+=balance;}else if kind==-1{payable-=balance;}else if party_group{if balance>0.0{receivable+=balance;}else{payable-=balance;}}}
      let brand_stock=yearly_stock_by_brand_as_of(&conn,&as_of)?;
      let stock=brand_stock.iter().map(|entry|entry.2).sum::<f64>();
      let total=receivable+stock;let net_pf=total-payable;
      let previous=if month==1||!previous_has_data{0.0}else{previous_net};
      let monthly=if has_data{net_pf-previous}else{0.0};
      if has_data{monthly_total+=monthly;}
      rows.push(serde_json::json!({"__month":format!("{year:04}-{month:02}"),"Month":format!("{}-{:02}",months[(month-1) as usize],year.rem_euclid(100)),"Total":if has_data{serde_json::json!(net_pf)}else{serde_json::Value::Null},"Monthly":if has_data{serde_json::json!(monthly)}else{serde_json::Value::Null},"__receivable":receivable,"__stock":stock,"__brandStock":brand_stock.iter().map(|(brand,quantity,amount)|serde_json::json!({"brand":brand,"quantity":quantity,"amount":amount})).collect::<Vec<_>>(),"__total":total,"__payable":payable,"__netPf":net_pf,"__hasData":if has_data{1}else{0}}));
      if has_data{previous_net=net_pf;previous_has_data=true;}else{previous_net=0.0;previous_has_data=false;}
    }
    for row in &mut rows{if let Some(object)=row.as_object_mut(){object.insert("__monthlyTotal".into(),serde_json::json!(monthly_total));}}
    return Ok(serde_json::json!({"columns":columns,"rows":rows}));
  } else if name=="Account Activity Summary" {
    let accounts={let mut q=conn.prepare("SELECT code,description,parent_code,opening_balance,opening_balance_side,account_type,party_type FROM accounts ORDER BY rowid").map_err(|e|e.to_string())?;q.query_map([],|r|Ok(YearlyAccount{code:r.get(0)?,description:r.get(1)?,parent_code:r.get(2)?,opening_balance:r.get(3)?,opening_balance_side:r.get(4)?,account_type:r.get(5)?,party_type:r.get(6)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
    let mut selected=HashSet::<String>::new();
    if !criteria.account.is_empty(){selected.insert(criteria.account.clone());let mut changed=true;while changed{changed=false;for account in &accounts{if let Some(parent)=&account.parent_code{if selected.contains(parent)&&!selected.contains(&account.code){selected.insert(account.code.clone());changed=true;}}}}}
    let purchase_code:Option<String>=conn.query_row("SELECT code FROM accounts WHERE description LIKE '%purchase%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
    let sales_code:Option<String>=conn.query_row("SELECT code FROM accounts WHERE description LIKE '%sales%' ORDER BY rowid LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
    fn consider_payment(best:&mut Option<(String,String,String,f64)>,date:String,doc:String,reference:String,amount:f64){
      let replace=best.as_ref().map(|(best_date,best_doc,_,_)|date>*best_date||(date==*best_date&&doc>*best_doc)).unwrap_or(true);
      if replace{*best=Some((date,doc,reference,amount));}
    }
    let mut ordered:Vec<&YearlyAccount>=accounts.iter().collect();
    ordered.sort_by(|a,b|a.code.to_lowercase().cmp(&b.code.to_lowercase()).then(a.code.cmp(&b.code)));
    for account in ordered {
      if !criteria.account.is_empty()&&!selected.contains(&account.code){continue;}
      if !report_contains(&format!("{} {}",account.code,account.description),&criteria.filter){continue;}
      let opening=if account.opening_balance_side=="CREDIT"{-account.opening_balance}else{account.opening_balance};
      let voucher_balance:f64=conn.query_row("SELECT COALESCE(SUM(vl.debit-vl.credit),0) FROM voucher_lines vl JOIN vouchers v ON v.number=vl.voucher_number WHERE vl.account_code=?1 AND (?2='' OR v.date<=?2)",rusqlite::params![&account.code,&criteria.to],|r|r.get(0)).map_err(|e|e.to_string())?;
      let purchase_moves:f64=if purchase_code.as_deref()==Some(account.code.as_str()){conn.query_row("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='PURCHASE' AND COALESCE(voucher_number,'')='' AND (?1='' OR date<=?1)",rusqlite::params![&criteria.to],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
      let sales_moves:f64=if sales_code.as_deref()==Some(account.code.as_str()){-conn.query_row::<f64,_,_>("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='SALE' AND COALESCE(voucher_number,'')='' AND (?1='' OR date<=?1)",rusqlite::params![&criteria.to],|r|r.get(0)).map_err(|e|e.to_string())?}else{0.0};
      let party_moves:f64=conn.query_row("SELECT COALESCE(SUM(CASE WHEN type='PURCHASE' THEN -total ELSE total END),0) FROM challans WHERE party=?1 AND COALESCE(voucher_number,'')='' AND (?2='' OR date<=?2)",rusqlite::params![&account.code,&criteria.to],|r|r.get(0)).map_err(|e|e.to_string())?;
      let cheque_balance:f64=conn.query_row("SELECT COALESCE(SUM(CASE WHEN direction='PAYMENT' AND party=?1 THEN amount WHEN direction='RECEIPT' AND party=?1 THEN -amount WHEN direction='PAYMENT' AND bank_account_code=?1 THEN -amount WHEN direction='RECEIPT' AND bank_account_code=?1 THEN amount ELSE 0 END),0) FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>'' AND (?2='' OR cleared_date<=?2) AND (party=?1 OR bank_account_code=?1)",rusqlite::params![&account.code,&criteria.to],|r|r.get(0)).map_err(|e|e.to_string())?;
      let balance=opening+voucher_balance+purchase_moves+sales_moves+party_moves+cheque_balance;
      let mut best_payment:Option<(String,String,String,f64)>=None;
      {
        let mut q=conn.prepare("SELECT v.date,v.number,COALESCE(TRIM(v.reference),''),MAX(COALESCE(NULLIF(TRIM(c.manual_id),''),NULLIF(TRIM(vl.cheque_number),''),NULLIF(TRIM(v.cheque_number),''),'')),SUM(ABS(vl.debit-vl.credit)) FROM vouchers v JOIN voucher_lines vl ON vl.voucher_number=v.number LEFT JOIN cheques c ON c.number=COALESCE(NULLIF(TRIM(vl.cheque_number),''),NULLIF(TRIM(v.cheque_number),'')) WHERE v.voucher_type IN ('PAYMENT','RECEIPT') AND COALESCE(v.is_auto,0)=0 AND vl.account_code=?1 AND (?2='' OR v.date>=?2) AND (?3='' OR v.date<=?3) GROUP BY v.number,v.date,v.reference ORDER BY v.date DESC,v.number DESC").map_err(|e|e.to_string())?;
        let entries=q.query_map(rusqlite::params![&account.code,&criteria.from,&criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,f64>(4)?))).map_err(|e|e.to_string())?;
        for entry in entries{let(date,number,reference,cheque_ref,amount)=entry.map_err(|e|e.to_string())?;let reference=if reference.trim().is_empty(){if cheque_ref.trim().is_empty(){number.clone()}else{cheque_ref}}else{reference};consider_payment(&mut best_payment,date,number,reference,amount);}
      }
      {
        let mut q=conn.prepare("SELECT cleared_date,number,COALESCE(NULLIF(TRIM(manual_id),''),number),amount FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>'' AND (party=?1 OR bank_account_code=?1) AND (?2='' OR cleared_date>=?2) AND (?3='' OR cleared_date<=?3) ORDER BY cleared_date DESC,number DESC").map_err(|e|e.to_string())?;
        let entries=q.query_map(rusqlite::params![&account.code,&criteria.from,&criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,f64>(3)?))).map_err(|e|e.to_string())?;
        for entry in entries{let(date,number,reference,amount)=entry.map_err(|e|e.to_string())?;consider_payment(&mut best_payment,date,number,reference,amount);}
      }
      let latest_sale_purchase:Option<(String,String,f64)>=conn.query_row("SELECT date,number,total FROM challans WHERE party=?1 AND type IN ('SALE','PURCHASE') AND (?2='' OR date>=?2) AND (?3='' OR date<=?3) ORDER BY date DESC,number DESC LIMIT 1",rusqlite::params![&account.code,&criteria.from,&criteria.to],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;
      if balance.abs()<1e-8&&best_payment.is_none()&&latest_sale_purchase.is_none()&&criteria.account!=account.code{continue;}
      let(payment_date,payment_amount)=match best_payment{Some((date,_doc,_reference,amount))=>(serde_json::json!(date),serde_json::json!(amount)),None=>(serde_json::json!(""),serde_json::Value::Null)};
      let(sale_purchase_date,sale_purchase_reference,sale_purchase_amount)=match latest_sale_purchase{Some((date,number,amount))=>(serde_json::json!(date),serde_json::json!(number),serde_json::json!(amount)),None=>(serde_json::json!(""),serde_json::json!(""),serde_json::Value::Null)};
      rows.push(serde_json::json!({"A/C Code":account.code,"Description":account.description,"Balance":balance,"Last Payment Date":payment_date,"Last Payment Amount":payment_amount,"Last Sale/Purchase Ref #":sale_purchase_reference,"Last Sale/Purchase Date":sale_purchase_date,"Last Sale/Purchase Amount":sale_purchase_amount}));
    }
  } else if name=="Party Ledger"||name=="Parchi Statement" {
    #[derive(Clone)]struct Line{date:String,doc:String,reference:String,narration:String,code:String,debit:f64,credit:f64,cheque_date:String,cheque_number:String,is_challan:bool}
    let accounts={let mut q=conn.prepare("SELECT code,description,parent_code,opening_balance,opening_balance_side FROM accounts ORDER BY rowid").map_err(|e|e.to_string())?;q.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,Option<String>>(2)?,r.get::<_,f64>(3)?,r.get::<_,String>(4)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
    let desc=|code:&str|accounts.iter().find(|a|a.0==code).map(|a|a.1.clone()).unwrap_or_else(||code.trim_start_matches("Party: ").to_owned());
    let include_all_accounts=name=="Party Ledger";
    let mut parties=HashSet::<String>::new();for a in &accounts{let mut current=Some(a);while let Some(account)=current{let group=account.1.trim().to_lowercase();if ["party","parties","receivable","receivables","recievable","recievables","payable","payables","customer","customers","vendor","vendors","supplier","suppliers"].contains(&group.as_str()){parties.insert(a.0.clone());break;}current=account.2.as_ref().and_then(|parent|accounts.iter().find(|x|&x.0==parent));}}
    if include_all_accounts{for a in &accounts{parties.insert(a.0.clone());}}
    let mut lines=Vec::<Line>::new();
    {let mut q=conn.prepare("SELECT v.date,v.number,COALESCE(v.reference,''),COALESCE(v.narration,''),vl.account_code,vl.debit,vl.credit,vl.cheque_number FROM vouchers v JOIN voucher_lines vl ON vl.voucher_number=v.number WHERE COALESCE(v.is_auto,0)=0 ORDER BY v.date,v.number,vl.line_number").map_err(|e|e.to_string())?;for r in q.query_map([],|r|Ok(Line{date:r.get(0)?,doc:r.get(1)?,reference:r.get(2)?,narration:r.get(3)?,code:r.get(4)?,debit:r.get(5)?,credit:r.get(6)?,cheque_number:r.get(7)?,cheque_date:String::new(),is_challan:false})).map_err(|e|e.to_string())?{let line=r.map_err(|e|e.to_string())?;if parties.contains(&line.code){lines.push(line);}}}
    {let mut q=conn.prepare("SELECT number,type,date,party,description,total FROM challans ORDER BY date,number").map_err(|e|e.to_string())?;for r in q.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,f64>(5)?))).map_err(|e|e.to_string())?{let (doc,kind,date,party,description,total)=r.map_err(|e|e.to_string())?;let code=if accounts.iter().any(|a|a.0==party){party.clone()}else{format!("Party: {party}")};if !parties.contains(&code)&&!desc(&code).to_lowercase().contains("cash")&&!desc(&code).to_lowercase().contains("bank"){parties.insert(code.clone());}if parties.contains(&code){lines.push(Line{date,doc:doc.clone(),reference:doc,narration:if description.trim().is_empty(){format!("{} {}",if kind=="PURCHASE"{"Purchase from"}else{"Sale to"},party)}else{description},code,debit:if kind=="SALE"{total}else{0.0},credit:if kind=="PURCHASE"{total}else{0.0},cheque_number:String::new(),cheque_date:String::new(),is_challan:true});}}}
    {let mut q=conn.prepare("SELECT number,cheque_date,party,amount,direction,COALESCE(manual_id,''),cleared_date,bank_account_code FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>'' ORDER BY cleared_date,number").map_err(|e|e.to_string())?;for r in q.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,f64>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,String>(6)?,r.get::<_,String>(7)?))).map_err(|e|e.to_string())?{let (number,_date,party,amount,direction,check,cleared,bank)=r.map_err(|e|e.to_string())?;if !accounts.iter().any(|a|a.0==bank){continue;}let code=if accounts.iter().any(|a|a.0==party){party.clone()}else{format!("Party: {party}")};let code_is_account=accounts.iter().any(|a|a.0==code);if (!include_all_accounts||!code_is_account)&&(desc(&code).to_lowercase().contains("cash")||desc(&code).to_lowercase().contains("bank")){continue;}parties.insert(code.clone());let narration=format!("Cheque {} {}",if direction=="PAYMENT"{"payment to"}else{"receipt from"},desc(&party));lines.push(Line{date:cleared.clone(),doc:number.clone(),narration:narration.clone(),reference:check.clone(),code:code.clone(),debit:if direction=="PAYMENT"{amount}else{0.0},credit:if direction=="RECEIPT"{amount}else{0.0},cheque_number:check.clone(),cheque_date:cleared.clone(),is_challan:false});if include_all_accounts&&bank!=code{lines.push(Line{date:cleared.clone(),doc:number,narration,reference:check.clone(),code:bank,debit:if direction=="RECEIPT"{amount}else{0.0},credit:if direction=="PAYMENT"{amount}else{0.0},cheque_number:check,cheque_date:cleared,is_challan:false});}}}
    let mut selected=HashSet::<String>::new();if !criteria.party.is_empty(){selected.insert(criteria.party.clone());let mut changed=true;while changed{changed=false;for a in &accounts{if let Some(parent)=&a.2{if selected.contains(parent)&&parties.contains(&a.0)&&selected.insert(a.0.clone()){changed=true;}}}}}
    let mut running=HashMap::<String,f64>::new();for code in &parties{let balance=accounts.iter().find(|a|&a.0==code).map(|a|if a.4=="CREDIT"{-a.3}else{a.3}).unwrap_or(0.0);running.insert(code.clone(),balance);}
    lines.retain(|line|!line.code.is_empty());lines.sort_by(|a,b|a.date.cmp(&b.date).then(a.doc.cmp(&b.doc)));
    let mut rows_by_party=HashMap::<String,Vec<serde_json::Value>>::new();
    for line in &lines{
      if !criteria.party.is_empty()&&!selected.contains(&line.code){continue;}
      let balance=running.entry(line.code.clone()).or_default();*balance+=line.debit-line.credit;
      if (!criteria.from.is_empty()&&line.date<criteria.from)||(!criteria.to.is_empty()&&line.date>criteria.to){continue;}
      let party=desc(&line.code);
      let text=format!("{} {} {} {} {} {}",line.code,party,line.doc,line.narration,line.reference,line.cheque_number);
      if !report_contains(&text,&criteria.filter){continue;}
      let cheque_number=line.cheque_number.clone();
      rows_by_party.entry(line.code.clone()).or_default().push(serde_json::json!({"__partyCode":line.code,"__salesPurchaseNumber":if line.is_challan {line.doc.clone()} else {String::new()},"Party":party,"Date":line.date,"Document No.":line.doc,"Description":line.narration,"Cheque number":cheque_number,"Cheque date":line.cheque_date,"Debit":line.debit,"Credit":line.credit,"Balance":*balance}));
    }
    let mut ordered:Vec<String>=parties.iter().filter(|code|criteria.party.is_empty()||selected.contains(*code)).cloned().collect();
    ordered.sort_by(|a,b|desc(a).to_lowercase().cmp(&desc(b).to_lowercase()).then(a.cmp(b)));
    for code in ordered{
      let opening=accounts.iter().find(|a|&a.0==&code).map(|a|if a.4=="CREDIT"{-a.3}else{a.3}).unwrap_or(0.0)+if criteria.from.is_empty(){0.0}else{lines.iter().filter(|l|l.code==code&&l.date<criteria.from).map(|l|l.debit-l.credit).sum::<f64>()};
      let party_rows=rows_by_party.remove(&code).unwrap_or_default();
      let has_opening=(opening.abs()>1e-8||!party_rows.is_empty())&&report_contains(&format!("{} opening balance",desc(&code)),&criteria.filter);
      if has_opening{rows.push(serde_json::json!({"Date":criteria.from,"Party":desc(&code),"__partyCode":code.clone(),"__isOpeningBalanceRow":1,"Document No.":"","Description":"Opening balance","Cheque number":"","Cheque date":"","Debit":0,"Credit":0,"Balance":opening}));}
      let debit_total:f64=party_rows.iter().filter_map(|r|r.get("Debit").and_then(serde_json::Value::as_f64)).sum();
      let credit_total:f64=party_rows.iter().filter_map(|r|r.get("Credit").and_then(serde_json::Value::as_f64)).sum();
      let closing=party_rows.iter().rev().find_map(|r|r.get("Balance").and_then(serde_json::Value::as_f64)).unwrap_or(opening);
      let has_rows=has_opening||!party_rows.is_empty();
      rows.extend(party_rows);
      if has_rows{rows.push(serde_json::json!({"Date":"","Party":desc(&code),"__partyCode":code,"__isTotalRow":1,"Document No.":"","Description":"","Cheque number":"","Cheque date":"","Debit":debit_total,"Credit":credit_total,"Balance":closing}));}
    }
  } else if name=="Party Wise Item Detail" {
    let mut q=conn.prepare("SELECT c.number,c.type,c.date,c.party,cl.item_code,COALESCE(cl.item_label,''),cl.quantity,CASE WHEN c.type='PURCHASE' THEN cl.purchase_rate ELSE cl.sale_rate END,cl.discount_percent,cl.amount,cl.brand,cl.category,i.description,(SELECT group_concat(brand,' ') FROM item_brand_assignments WHERE item_code=cl.item_code),(SELECT group_concat(category,' ') FROM item_category_assignments WHERE item_code=cl.item_code),COALESCE((SELECT description FROM accounts WHERE code=c.party OR code='Party: '||c.party LIMIT 1),c.party) FROM challans c JOIN challan_lines cl ON cl.challan_number=c.number LEFT JOIN items i ON i.code=cl.item_code WHERE c.type IN ('SALE','PURCHASE') AND (?1='' OR c.date>=?1) AND (?2='' OR c.date<=?2) AND (?3='' OR c.party=?3) AND (?4='' OR cl.item_code=?4) ORDER BY COALESCE((SELECT description FROM accounts WHERE code=c.party OR code='Party: '||c.party LIMIT 1),c.party) COLLATE NOCASE,cl.brand COLLATE NOCASE,cl.category COLLATE NOCASE,COALESCE(i.description,cl.item_label,cl.item_code) COLLATE NOCASE,c.date,c.number,cl.line_number").map_err(|e|e.to_string())?;
    let rs=q.query_map(rusqlite::params![criteria.from,criteria.to,criteria.party,criteria.item],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,f64>(8)?,r.get::<_,f64>(9)?,r.get::<_,String>(10)?,r.get::<_,String>(11)?,r.get::<_,Option<String>>(12)?.unwrap_or_default(),r.get::<_,String>(13)?,r.get::<_,String>(14)?,r.get::<_,String>(15)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    for (number,kind,date,party,code,label,qty,rate,discount,amount,brand,category,description,item_brands,item_categories,party_name) in rs {
      let b=brand.trim();let c=category.trim();let match_brand=criteria.brand.is_empty()||b==criteria.brand||(b.is_empty()&&item_brands.to_lowercase().contains(&criteria.brand.to_lowercase()));let match_category=criteria.category.is_empty()||c==criteria.category||(c.is_empty()&&item_categories.to_lowercase().contains(&criteria.category.to_lowercase()));
      let filter_text=format!("{code} {label} {description} {brand} {category} {number} {party} {party_name} {date} {kind}");if !match_brand||!match_category||!report_contains(&filter_text,&criteria.filter){continue;}
      let item_name=if description.trim().is_empty(){if label.trim().is_empty(){code.clone()}else{label.clone()}}else{description};
      rows.push(serde_json::json!({"__itemCode":code,"Party":party_name,"Brand":brand,"Category":category,"Item":item_name,"Type":if kind=="PURCHASE"{"PC"}else{"SC"},"Ref #":number,"Date":date,"Quantity":qty,"Rate list":rate,"Discount %":discount,"Amount":amount}));
    }
  } else if name=="Aging Report" {
    let mut q=conn.prepare("SELECT party,SUM(total) FROM challans WHERE (?1='' OR date<=?1) GROUP BY party ORDER BY party").map_err(|e|e.to_string())?;
    let totals=q.query_map([&criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut paid=HashMap::<String,f64>::new();let mut p=conn.prepare("SELECT vl.account_code,SUM(CASE WHEN v.voucher_type='PAYMENT' THEN vl.debit ELSE vl.credit END) FROM vouchers v JOIN voucher_lines vl ON vl.voucher_number=v.number WHERE v.voucher_type IN ('PAYMENT','RECEIPT') AND (?1='' OR v.date<=?1) GROUP BY vl.account_code").map_err(|e|e.to_string())?;
    for entry in p.query_map([&criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).map_err(|e|e.to_string())? {let (code,amount)=entry.map_err(|e|e.to_string())?;paid.insert(code,amount);}
    for (party,total) in totals {let description=conn.query_row("SELECT description FROM accounts WHERE code=?1",[&party],|r|r.get::<_,String>(0)).unwrap_or_else(|_|party.trim_start_matches("Party: ").to_owned());if !criteria.party.is_empty()&&party!=criteria.party{continue}if !report_contains(&description,&criteria.filter){continue;}let amount=paid.get(&party).copied().unwrap_or(0.0);rows.push(serde_json::json!({"Party":description,"Total":total,"Paid":amount,"Remaining":(total-amount).max(0.0)}));}
  } else if name=="Stock Ledger Item Wise"||name=="Stock Valuation Summary" {
    #[derive(Clone)]
    struct Lot{code:String,location:String,kind:String,doc:String,qty:f64,original_qty:f64,cost:f64,brand:String,category:String,date:String,order:i64,deductions:Vec<Lot>}
    let mut q=conn.prepare("SELECT m.date,m.id,m.document,m.type,m.item_code,m.location,m.quantity,m.rate,m.brand,m.category,COALESCE((SELECT cl.purchase_rate FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.rate FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.brand FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),''),COALESCE((SELECT cl.category FROM challan_lines cl WHERE cl.challan_number=m.document AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),''),COALESCE(i.description,''),COALESCE(i.purchase_rate,0),(SELECT brand FROM item_brand_assignments WHERE item_code=m.item_code ORDER BY brand COLLATE NOCASE LIMIT 1),(SELECT category FROM item_category_assignments WHERE item_code=m.item_code ORDER BY category COLLATE NOCASE LIMIT 1) FROM stock_movements m LEFT JOIN items i ON i.code=m.item_code WHERE (?1='' OR m.date<=?1) ORDER BY m.date,m.id").map_err(|e|e.to_string())?;
    let moves=q.query_map([&criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,String>(8)?,r.get::<_,String>(9)?,r.get::<_,f64>(10)?,r.get::<_,f64>(11)?,r.get::<_,String>(12)?,r.get::<_,String>(13)?,r.get::<_,String>(14)?,r.get::<_,f64>(15)?,r.get::<_,String>(16)?,r.get::<_,String>(17)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut queues=HashMap::<String,Vec<Lot>>::new();let mut transfers=HashMap::<String,f64>::new();let mut pending=HashMap::<String,f64>::new();
    for m in &moves{let key=format!("{}\0{}",m.4,m.5);let queue=queues.entry(key.clone()).or_default();if m.6>0.0{let tk=format!("{}\0{}",m.2,m.4);let raw=if m.7>0.0{m.7}else if m.3=="TRANSFER IN"{transfers.get(&tk).copied().unwrap_or(m.15)}else if m.10>0.0{m.10}else if m.11>0.0{m.11}else{m.15};let take=if m.3=="TRANSFER IN"{pending.get(&key).copied().unwrap_or(0.0).min(m.6)}else{0.0};let p=pending.entry(key).or_default();*p=(*p-m.6).max(0.0);let available=m.6-take;if available>1e-8{queue.push(Lot{code:m.4.clone(),location:m.5.clone(),kind:if m.3=="PURCHASE"{"PC".into()}else if m.3=="OPENING"{"OP".into()}else if m.3=="TRANSFER IN"{"TR".into()}else{m.3.clone()},doc:m.2.clone(),qty:available,original_qty:available,cost:raw,brand:if !m.12.trim().is_empty(){m.12.clone()}else if !m.8.trim().is_empty(){m.8.clone()}else{m.16.clone()},category:if !m.13.trim().is_empty(){m.13.clone()}else if !m.9.trim().is_empty(){m.9.clone()}else{m.17.clone()},date:m.0.clone(),order:m.1,deductions:Vec::new()});}}else if m.6<0.0&&(m.3=="SALE"||m.3=="TRANSFER OUT"){let mut left=m.6.abs();let mut used=0.0;let mut amount=0.0;for lot in queue.iter_mut(){let n=left.min(lot.qty);if n<=1e-8{break;}lot.qty-=n;left-=n;used+=n;amount+=n*lot.cost;let kind=if m.3=="SALE"{"SALE".to_owned()}else{"TRANSFER OUT".to_owned()};lot.deductions.push(Lot{code:lot.code.clone(),location:lot.location.clone(),kind,doc:m.2.clone(),qty:-n,original_qty:-n,cost:lot.cost,brand:lot.brand.clone(),category:lot.category.clone(),date:m.0.clone(),order:m.1,deductions:Vec::new()});if left<=1e-8{break;}}if m.3=="TRANSFER OUT"&&used>1e-8{transfers.insert(format!("{}\0{}",m.2,m.4),amount/used);}}}
    if name=="Stock Valuation Summary"{let mut grouped=HashMap::<String,(String,String,String,String,f64,f64,f64)>::new();for lot in queues.values().flatten(){if lot.qty<=1e-8||(!criteria.item.is_empty()&&lot.code!=criteria.item)||(!criteria.location.is_empty()&&lot.location!=criteria.location){continue;}let item=conn.query_row("SELECT description,purchase_rate FROM items WHERE code=?1",[&lot.code],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).optional().map_err(|e|e.to_string())?.unwrap_or_default();let brand=if !lot.brand.trim().is_empty(){lot.brand.trim()}else{""};let category=lot.category.trim();if (!criteria.brand.is_empty()&&brand!=criteria.brand)||(!criteria.category.is_empty()&&category!=criteria.category)||!report_contains(&format!("{brand} {category} {} {} {}",lot.code,item.0,lot.location),&criteria.filter){continue;}let key=format!("{brand}\0{category}\0{}\0{}",lot.code,lot.location);let entry=grouped.entry(key).or_insert((brand.into(),category.into(),format!("{} ({})",if item.0.is_empty(){lot.code.clone()}else{item.0},lot.code),lot.location.clone(),item.1,0.0,0.0));entry.5+=lot.qty;entry.6+=lot.qty*lot.cost;}let mut values:Vec<_>=grouped.into_values().collect();values.sort_by(|a,b|a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)).then(a.3.cmp(&b.3)));for (brand,category,item,location,rate,qty,amount) in values{rows.push(serde_json::json!({"Brand":brand,"Category":category,"Item":item,"Rate list":rate,"Location":location,"Quantity":qty,"Cost":if qty!=0.0{amount/qty}else{0.0},"Amount":amount,"Discount %":if rate*qty!=0.0{(rate*qty-amount)*100.0/(rate*qty)}else{0.0}}));}}
    else{let mut grouped=HashMap::<String,Vec<Lot>>::new();for lot in queues.values().flatten(){if lot.original_qty<=1e-8||(!criteria.item.is_empty()&&lot.code!=criteria.item)||(!criteria.location.is_empty()&&lot.location!=criteria.location){continue;}let item=conn.query_row("SELECT description,purchase_rate FROM items WHERE code=?1",[&lot.code],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).optional().map_err(|e|e.to_string())?.unwrap_or_default();if (!criteria.brand.is_empty()&&lot.brand!=criteria.brand&&item.0.is_empty())||(!criteria.category.is_empty()&&lot.category!=criteria.category&&item.0.is_empty()){continue;}let lot_text=format!("{} {} {} {} {}",lot.code,item.0,lot.doc,lot.location,lot.kind);let deduction_matches=lot.deductions.iter().any(|d|report_contains(&format!("{} {} {} {} {}",d.code,item.0,d.doc,d.location,d.kind),&criteria.filter));if !report_contains(&lot_text,&criteria.filter)&&!deduction_matches{continue;}grouped.entry(lot.code.clone()).or_default().push(lot.clone());}let mut codes:Vec<_>=grouped.keys().cloned().collect();codes.sort_by(|a,b|{let al=&grouped[a][0];let bl=&grouped[b][0];al.brand.trim().to_lowercase().cmp(&bl.brand.trim().to_lowercase()).then(al.category.trim().to_lowercase().cmp(&bl.category.trim().to_lowercase())).then(a.to_lowercase().cmp(&b.to_lowercase()))});for code in codes{let lots=grouped.get_mut(&code).unwrap();lots.sort_by(|a,b|a.date.cmp(&b.date).then(a.order.cmp(&b.order)).then(a.doc.cmp(&b.doc)));let item=conn.query_row("SELECT description,purchase_rate FROM items WHERE code=?1",[&code],|r|Ok((r.get::<_,String>(0)?,r.get::<_,f64>(1)?))).optional().map_err(|e|e.to_string())?.unwrap_or_default();let mut total_qty=0.0;let mut total_amount=0.0;for lot in lots.iter(){total_qty+=lot.original_qty;let lot_amount=lot.original_qty*lot.cost;total_amount+=lot_amount;rows.push(serde_json::json!({"Brand":lot.brand,"Category":lot.category,"Item Code":lot.code,"Description":if item.0.is_empty(){lot.code.clone()}else{item.0.clone()},"Type":lot.kind,"Document No.":lot.doc,"Location":lot.location,"Balance Qty":lot.original_qty,"Cost Price":lot.cost,"Rate List":item.1,"Discount %":if item.1!=0.0{(item.1-lot.cost)*100.0/item.1}else{0.0},"Amount":lot_amount}));let mut deductions=lot.deductions.clone();deductions.sort_by(|a,b|a.date.cmp(&b.date).then(a.order.cmp(&b.order)).then(a.doc.cmp(&b.doc)));for d in deductions{if d.kind=="SALE"{continue;}let deduction_amount=d.qty*d.cost;total_qty+=d.qty;total_amount+=deduction_amount;rows.push(serde_json::json!({"Brand":d.brand,"Category":d.category,"Item Code":d.code,"Description":if item.0.is_empty(){d.code.clone()}else{item.0.clone()},"Type":d.kind,"Document No.":d.doc,"Location":d.location,"Balance Qty":d.qty,"Cost Price":d.cost,"Rate List":item.1,"Discount %":if item.1!=0.0{(item.1-d.cost)*100.0/item.1}else{0.0},"Amount":deduction_amount}));}}rows.push(serde_json::json!({"Brand":"","Category":"","Item Code":"","Description":"","Type":"","Document No.":"","Location":"","Balance Qty":total_qty,"Cost Price":if total_qty>0.0{total_amount/total_qty}else{0.0},"Rate List":"","Discount %":if item.1*total_qty!=0.0{(item.1*total_qty-total_amount)*100.0/(item.1*total_qty)}else{0.0},"Amount":total_amount,"__isTotalRow":1}));}}
  } else if name=="Stock Ledger" {
    let mut items=conn.prepare("SELECT code,description,(SELECT brand FROM item_brand_assignments WHERE item_code=items.code ORDER BY brand COLLATE NOCASE LIMIT 1),(SELECT category FROM item_category_assignments WHERE item_code=items.code ORDER BY category COLLATE NOCASE LIMIT 1) FROM items ORDER BY (SELECT brand FROM item_brand_assignments WHERE item_code=items.code ORDER BY brand COLLATE NOCASE LIMIT 1) COLLATE NOCASE,(SELECT category FROM item_category_assignments WHERE item_code=items.code ORDER BY category COLLATE NOCASE LIMIT 1) COLLATE NOCASE,description COLLATE NOCASE,code COLLATE NOCASE").map_err(|e|e.to_string())?;
    let item_rows=items.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,Option<String>>(2)?.unwrap_or_default(),r.get::<_,Option<String>>(3)?.unwrap_or_default()))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut movement_stmt=conn.prepare("SELECT m.id,m.date,m.document,m.type,m.item_code,m.location,m.quantity,m.rate,m.brand,m.category,COALESCE(c.type,''),COALESCE(NULLIF(pg.party_name,''),c.party,''),COALESCE((SELECT cl.sale_rate FROM challan_lines cl WHERE cl.challan_number=c.number AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.purchase_rate FROM challan_lines cl WHERE cl.challan_number=c.number AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),COALESCE((SELECT cl.rate FROM challan_lines cl WHERE cl.challan_number=c.number AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),0),i.description,COALESCE((SELECT cl.brand FROM challan_lines cl WHERE cl.challan_number=c.number AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),''),COALESCE((SELECT cl.category FROM challan_lines cl WHERE cl.challan_number=c.number AND cl.item_code=m.item_code ORDER BY cl.line_number LIMIT 1),'') FROM stock_movements m LEFT JOIN challans c ON c.number=m.document LEFT JOIN pending_goods pg ON m.document='PENDING-'||pg.id LEFT JOIN items i ON i.code=m.item_code ORDER BY m.date,m.id").map_err(|e|e.to_string())?;
    let movements=movement_stmt.query_map([],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,String>(8)?,r.get::<_,String>(9)?,r.get::<_,String>(10)?,r.get::<_,String>(11)?,r.get::<_,f64>(12)?,r.get::<_,f64>(13)?,r.get::<_,f64>(14)?,r.get::<_,String>(15)?,r.get::<_,String>(16)?,r.get::<_,String>(17)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut opening=HashMap::<String,f64>::new();for m in &movements{if m.3=="OPENING"||(!criteria.from.is_empty()&&m.1<criteria.from){*opening.entry(m.4.clone()).or_default()+=m.6;}}
    let mut running=opening.clone();let mut final_by_id=HashMap::<i64,f64>::new();for m in &movements{if m.3=="OPENING"||(!criteria.from.is_empty()&&m.1<criteria.from)||(!criteria.to.is_empty()&&m.1>criteria.to){continue;}let next=running.entry(m.4.clone()).or_default();*next+=m.6;final_by_id.insert(m.0,*next);}
    let mut groups=HashMap::<String,Vec<serde_json::Value>>::new();let mut opening_rows=HashMap::<String,serde_json::Value>::new();
    for (code,description,item_brand,item_category) in item_rows {if !criteria.item.is_empty()&&criteria.item!=code{continue;}let related:Vec<_>=movements.iter().filter(|m|m.4==code&&m.3!="OPENING").collect();let mut locations:Vec<String>=related.iter().map(|m|m.5.clone()).collect();locations.sort();locations.dedup();if !criteria.location.is_empty(){locations=vec![criteria.location.clone()]}if locations.is_empty(){locations.push(String::new())}let open=opening.get(&code).copied().unwrap_or(0.0);
      let mut first_brand=item_brand.clone();let mut first_category=item_category.clone();if let Some(m)=related.first(){if !m.16.trim().is_empty(){first_brand=m.16.trim().to_owned()}else if !m.8.trim().is_empty(){first_brand=m.8.trim().to_owned()}if !m.17.trim().is_empty(){first_category=m.17.trim().to_owned()}else if !m.9.trim().is_empty(){first_category=m.9.trim().to_owned()}}
      if (!criteria.brand.is_empty()&&criteria.brand!=first_brand)||(!criteria.category.is_empty()&&criteria.category!=first_category){continue;}
      if !opening_rows.contains_key(&code){opening_rows.insert(code.clone(),serde_json::json!({"Date":"","Document No.":"Opening balance","Brand":first_brand,"Category":first_category,"Item":if description.is_empty(){code.clone()}else{description.clone()},"Location":"","Quantity In":open.max(0.0),"Quantity Out":(-open).max(0.0),"Final Quantity":open,"Party":"","Rate":"","__isOpeningBalanceRow":1}));}
      for location in locations {let mut entries=Vec::new();for m in &related{if m.5!=location||(!criteria.to.is_empty()&&m.1>criteria.to){continue;}if (!criteria.brand.is_empty()&&!criteria.brand.eq_ignore_ascii_case(if !m.16.trim().is_empty(){m.16.trim()}else if !m.8.trim().is_empty(){m.8.trim()}else{&first_brand}))||(!criteria.category.is_empty()&&!criteria.category.eq_ignore_ascii_case(if !m.17.trim().is_empty(){m.17.trim()}else if !m.9.trim().is_empty(){m.9.trim()}else{&first_category})){continue;}let desc=if description.is_empty(){&code}else{&description};let party_name=if m.3=="PENDING GOODS"{m.11.trim_start_matches("Party: ").to_owned()}else{conn.query_row("SELECT description FROM accounts WHERE code=?1 OR code=?2 LIMIT 1",rusqlite::params![m.11,format!("Party: {}",m.11)],|r|r.get::<_,String>(0)).optional().map_err(|e|e.to_string())?.unwrap_or_else(||m.11.trim_start_matches("Party: ").to_owned())};if !report_contains(&format!("{} {} {} {} {} {}",m.2,code,desc,location,m.3,party_name),&criteria.filter){continue;}let rate=if m.10=="SALE"&&m.12!=0.0{m.12}else if m.7!=0.0{m.7}else if m.13!=0.0{m.13}else{m.14};entries.push(serde_json::json!({"Date":m.1,"Document No.":m.2,"Brand":if m.16.trim().is_empty(){&first_brand}else{&m.16},"Category":if m.17.trim().is_empty(){&first_category}else{&m.17},"Item":desc,"Location":location,"Quantity In":m.6.max(0.0),"Quantity Out":(-m.6).max(0.0),"Final Quantity":final_by_id.get(&m.0).copied().unwrap_or(open),"__stockMovementOrder":m.0,"Party":party_name,"Rate":rate}));}
        groups.insert(format!("{code}\0{location}"),entries);
      }
    }
    let mut codes:Vec<String>=opening_rows.keys().cloned().collect();codes.sort_by(|a,b|{let x=&opening_rows[a];let y=&opening_rows[b];x["Brand"].as_str().unwrap_or("").to_lowercase().cmp(&y["Brand"].as_str().unwrap_or("").to_lowercase()).then(x["Category"].as_str().unwrap_or("").to_lowercase().cmp(&y["Category"].as_str().unwrap_or("").to_lowercase())).then(x["Item"].as_str().unwrap_or("").to_lowercase().cmp(&y["Item"].as_str().unwrap_or("").to_lowercase())).then(a.to_lowercase().cmp(&b.to_lowercase()))});for code in codes{if let Some(row)=opening_rows.remove(&code){rows.push(row);}let mut locations:Vec<_>=groups.keys().filter(|k|k.starts_with(&format!("{code}\0"))).cloned().collect();locations.sort();for key in locations{if let Some(mut entries)=groups.remove(&key){entries.sort_by_key(|r|r.get("__stockMovementOrder").and_then(|v|v.as_i64()).unwrap_or(0));rows.extend(entries);}}}
  } else {
    // The same resolver as the JS fallback: stored cost, item opening rate,
    // most recent purchase on or before sale date, then list rate.
    let mut q=conn.prepare("SELECT c.number,c.date,cl.item_code,COALESCE(cl.item_label,''),cl.quantity,cl.rate,cl.purchase_rate,cl.sale_rate,cl.amount,i.description,i.item_rate,i.purchase_rate FROM challans c JOIN challan_lines cl ON cl.challan_number=c.number LEFT JOIN items i ON i.code=cl.item_code WHERE c.type='SALE' AND (?1='' OR c.date>=?1) AND (?2='' OR c.date<=?2) ORDER BY c.date,c.number,cl.line_number").map_err(|e|e.to_string())?;
    let sales=q.query_map(rusqlite::params![criteria.from,criteria.to],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,f64>(4)?,r.get::<_,f64>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,f64>(8)?,r.get::<_,Option<String>>(9)?.unwrap_or_default(),r.get::<_,f64>(10)?,r.get::<_,f64>(11)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut totals=HashMap::<String,(String,f64,f64)>::new();for (ref_no,date,item,label,qty,line_rate,stored,_sale_rate,amount,_description,item_rate,list_rate) in sales {let historical: f64=conn.query_row("SELECT cl.purchase_rate FROM challans c JOIN challan_lines cl ON cl.challan_number=c.number WHERE c.type='PURCHASE' AND cl.item_code=?1 AND c.date<=?2 AND cl.purchase_rate>0 ORDER BY c.date DESC,c.number DESC,cl.line_number DESC LIMIT 1",rusqlite::params![item,date],|r|r.get(0)).optional().map_err(|e|e.to_string())?.unwrap_or(0.0);let cost=if stored>0.0&&stored!=list_rate&&stored!=line_rate{stored}else if item_rate>0.0{item_rate}else if historical>0.0{historical}else if stored>0.0&&stored!=line_rate{stored}else{list_rate.max(0.0)};let purchase=cost*qty;let entry=totals.entry(ref_no.clone()).or_insert((date,0.0,0.0));entry.1+=purchase;entry.2+=amount;let _=(label,item);}let mut grouped:Vec<_>=totals.into_iter().collect();grouped.sort_by(|a,b|a.1.0.cmp(&b.1.0).then(a.0.cmp(&b.0)));for (ref_no,(date,purchase,sale)) in grouped{if !report_contains(&format!("{ref_no}"),&criteria.filter){continue;}let profit=sale-purchase;rows.push(serde_json::json!({"Date":date,"Ref #":ref_no,"Purchase amount":purchase,"Sale amount":sale,"Profit":profit,"Profit %":if purchase!=0.0{profit*100.0/purchase}else{0.0}}));}
  }
  if name=="Parchi Statement" {
    let mut statement=Vec::<serde_json::Value>::new();
    for row in rows {
      if row.get("__isTotalRow").and_then(|v|v.as_i64()).unwrap_or(0)!=0 { continue; }
      let opening=row.get("__isOpeningBalanceRow").and_then(|v|v.as_i64()).unwrap_or(0)!=0;
      let date=if opening { "Opening".to_owned() } else { row.get("Date").and_then(|v|v.as_str()).unwrap_or("").to_owned() };
      let amount=if opening { row.get("Balance").and_then(|v|v.as_f64()).unwrap_or(0.0) } else { row.get("Debit").and_then(|v|v.as_f64()).unwrap_or(0.0)+row.get("Credit").and_then(|v|v.as_f64()).unwrap_or(0.0) };
      let description=row.get("Party").and_then(|value|value.as_str()).unwrap_or("").to_owned();
      let cheque_number=if opening {String::new()}else{row.get("Cheque number").and_then(|v|v.as_str()).filter(|value|!value.trim().is_empty()).unwrap_or("—").to_owned()};
      let sp_number=if opening {""}else{row.get("__salesPurchaseNumber").and_then(|v|v.as_str()).unwrap_or("")};
      let amount_value=if opening&&amount.abs()<1e-8{serde_json::json!("—")}else{serde_json::json!(amount)};
      statement.push(serde_json::json!({"Date":date,"Description":description,"S/P #":sp_number,"Amount":amount_value,"Cheque #":cheque_number,"Cheque date":if opening {""} else {row.get("Cheque date").and_then(|v|v.as_str()).unwrap_or("")},"__isOpeningBalanceRow":if opening {1}else{0}}));
      if !opening { statement.push(serde_json::json!({"Date":"","Description":"","S/P #":"","Amount":row.get("Balance").and_then(|v|v.as_f64()).unwrap_or(0.0),"Cheque #":"","Cheque date":"","__isRunningBalanceRow":1})); }
    }
    return Ok(serde_json::json!({"columns":columns,"rows":statement}));
  }
  Ok(serde_json::json!({"columns":columns,"rows":rows}))
}
#[tauri::command(rename="reports:run")]
fn reports_run(name:String,criteria:ReportCriteria,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{let auth=state.0.lock().map_err(|e|e.to_string())?;let session=auth.session.as_ref().ok_or("Please sign in to continue")?;if !session.permissions.iter().any(|p|p=="Reports"){return Err("Your account does not have permission for this operation".into())}drop(auth);reports_run_impl(&name,criteria,&db)}

#[tauri::command(rename="reports:export-pdf")]
async fn reports_export_pdf(file_name: String, landscape: bool, content: String, share: Option<bool>, app: tauri::AppHandle, state: tauri::State<'_, AuthState>, remote:tauri::State<'_,RemoteAuthState>) -> Result<serde_json::Value, String> {
  if share.unwrap_or(false) {
    let locally_signed_in=state.0.lock().map_err(|e|e.to_string())?.session.is_some();
    let remotely_signed_in=remote.token.lock().map_err(|e|e.to_string())?.is_some();
    if !locally_signed_in && !remotely_signed_in { return Err("Please sign in to continue".into()); }
  } else {
    report_export_authorized(&app,&state,&remote).await?;
  }
  let safe=file_name.chars().map(|c| if c.is_ascii_alphanumeric()||c=='-'||c=='_' {c} else {'-'}).take(100).collect::<String>();
  tauri::async_runtime::spawn_blocking(move || {
    let file_name=format!("{}.pdf",if safe.is_empty(){"report"}else{&safe});
    let path=if share.unwrap_or(false) {
      let directory=app.path().temp_dir().map_err(|e|e.to_string())?.join("purchase-sale-share");
      std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;
      directory.join(&file_name)
    } else {
      let Some(path)=app.dialog().file().set_title("Export report as PDF").set_file_name(&file_name).add_filter("PDF document", &["pdf"]).blocking_save_file() else { return Ok(serde_json::json!({"canceled":true})); };
      path.into_path().map_err(|e|e.to_string())?
    };
    let max_line_chars=if landscape{180}else{90};
    let mut text=Vec::new();
    for line in content.lines() {
      let line=line.chars().filter(|c| c.is_ascii() && (*c as u8)>=32).collect::<String>();
      if line.is_empty() { text.push(String::new()); }
      else { text.extend(line.as_bytes().chunks(max_line_chars).map(|chunk| String::from_utf8_lossy(chunk).into_owned())); }
    }
    let pages=if text.is_empty(){vec![Vec::new()]}else{text.chunks(55).map(|page|page.to_vec()).collect::<Vec<_>>()};
    let escape=|s:&str|s.replace('\\',"\\\\").replace('(',"\\(").replace(')',"\\)");
    let page_ids=(0..pages.len()).map(|index|4+index*2).collect::<Vec<_>>();
    let kids=page_ids.iter().map(|id|format!("{id} 0 R")).collect::<Vec<_>>().join(" ");
    let mut objects=vec!["<< /Type /Catalog /Pages 2 0 R >>".to_string(),format!("<< /Type /Pages /Kids [{kids}] /Count {} >>",pages.len()),"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string()];
    for (index,page_lines) in pages.iter().enumerate() {
      let mut stream=String::from("BT /F1 9 Tf 40 800 Td 12 TL\n");
      for line in page_lines { stream.push_str(&format!("({}) Tj T*\n",escape(line))); }
      stream.push_str("ET");
      let page_id=4+index*2;
      let content_id=page_id+1;
      objects.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>",if landscape{"1190"}else{"595"}));
      objects.push(format!("<< /Length {} >>\nstream\n{}\nendstream",stream.len(),stream));
    }
    let mut pdf=String::from("%PDF-1.4\n"); let mut offsets=vec![0usize];
    for (i,obj) in objects.iter().enumerate(){ offsets.push(pdf.len()); pdf.push_str(&format!("{} 0 obj\n{}\nendobj\n",i+1,obj)); }
    let xref=pdf.len(); pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n",objects.len()+1)); for off in offsets.iter().skip(1){pdf.push_str(&format!("{off:010} 00000 n \n"));} pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",objects.len()+1,xref));
    std::fs::write(&path,pdf.as_bytes()).map_err(|e|e.to_string())?;
    Ok(serde_json::json!({"canceled":false,"path":path.to_string_lossy()}))
  }).await.map_err(|error|error.to_string())?
}

async fn report_export_authorized(app:&tauri::AppHandle,state:&tauri::State<'_, AuthState>,remote:&tauri::State<'_,RemoteAuthState>) -> Result<(), String> {
  {
    let auth=state.0.lock().map_err(|e|e.to_string())?;
    if let Some(session)=auth.session.as_ref(){if !session.permissions.iter().any(|p|p=="Reports"){return Err("Your account does not have permission for this operation".into());}return Ok(());}
  }
  let token=remote.token.lock().map_err(|e|e.to_string())?.clone().ok_or("Please sign in to continue")?;
  tauri::async_runtime::spawn_blocking({let app=app.clone();move||remote_rpc_request(&app,RemoteRpcInput{channel:"reports:authorize-export".into(),args:vec![]},Some(token)).map(|_|())}).await.map_err(|e|e.to_string())??; Ok(())
}
fn report_safe_name(file_name: &str, extension: &str) -> String {
  let safe=file_name.trim().chars().map(|c| if c.is_ascii_alphanumeric()||c=='-'||c=='_' {c} else {'-'}).take(100).collect::<String>();
  format!("{}.{}",if safe.is_empty(){"report"}else{&safe},extension)
}
fn report_csv(title: &str, subtitle: &str, columns: &[String], rows: &[serde_json::Value]) -> String {
  let cell = |value: &serde_json::Value| {
    let text=match value { serde_json::Value::Null=>String::new(), serde_json::Value::String(v)=>v.clone(), _=>value.to_string() };
    let safe=if value.is_string() && text.trim_start().chars().next().is_some_and(|c| matches!(c,'='|'+'|'@'|'-')) { format!("'{text}") } else { text };
    format!("\"{}\"",safe.replace('"',"\"\""))
  };
  let mut lines=vec![cell(&serde_json::Value::String(title.to_owned())),cell(&serde_json::Value::String(subtitle.to_owned())),String::new(),columns.iter().map(|v|cell(&serde_json::Value::String(v.clone()))).collect::<Vec<_>>().join(",")];
  for row in rows { lines.push(columns.iter().map(|column|cell(row.get(column).unwrap_or(&serde_json::Value::Null))).collect::<Vec<_>>().join(",")); }
  format!("\u{feff}{}",lines.join("\r\n"))
}
fn report_xml(value: &str) -> String { value.chars().filter(|c| !matches!(*c as u32,0..=8|11|12|14..=31)).map(|c|match c {'&'=>"&amp;".into(),'<'=>"&lt;".into(),'>'=>"&gt;".into(),'"'=>"&quot;".into(),'\''=>"&apos;".into(),_=>c.to_string()}).collect() }
fn report_crc32(bytes: &[u8]) -> u32 { let mut crc=0xffff_ffffu32; for byte in bytes { crc^=*byte as u32; for _ in 0..8 { crc=(crc>>1)^(if crc&1==1 {0xedb8_8320}else{0}); } } !crc }
fn report_zip(files: Vec<(&str,String)>) -> Vec<u8> {
  let mut out=Vec::new(); let mut central=Vec::new();
  for (name,content) in files { let data=content.as_bytes(); let name=name.as_bytes(); let crc=report_crc32(data); let offset=out.len() as u32;
    out.extend_from_slice(&0x04034b50u32.to_le_bytes());out.extend_from_slice(&20u16.to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out.extend_from_slice(&crc.to_le_bytes());out.extend_from_slice(&(data.len() as u32).to_le_bytes());out.extend_from_slice(&(data.len() as u32).to_le_bytes());out.extend_from_slice(&(name.len() as u16).to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out.extend_from_slice(name);out.extend_from_slice(data);
    central.extend_from_slice(&0x02014b50u32.to_le_bytes());central.extend_from_slice(&20u16.to_le_bytes());central.extend_from_slice(&20u16.to_le_bytes());central.extend_from_slice(&0u16.to_le_bytes());central.extend_from_slice(&0u16.to_le_bytes());central.extend_from_slice(&0u16.to_le_bytes());central.extend_from_slice(&0u16.to_le_bytes());central.extend_from_slice(&crc.to_le_bytes());central.extend_from_slice(&(data.len() as u32).to_le_bytes());central.extend_from_slice(&(data.len() as u32).to_le_bytes());central.extend_from_slice(&(name.len() as u16).to_le_bytes());central.extend_from_slice(&[0;8]);central.extend_from_slice(&0u32.to_le_bytes());central.extend_from_slice(&offset.to_le_bytes());central.extend_from_slice(name);
  }
  let start=out.len() as u32;out.extend_from_slice(&central);let size=central.len() as u32;out.extend_from_slice(&0x06054b50u32.to_le_bytes());out.extend_from_slice(&[0;4]);out.extend_from_slice(&5u16.to_le_bytes());out.extend_from_slice(&5u16.to_le_bytes());out.extend_from_slice(&size.to_le_bytes());out.extend_from_slice(&start.to_le_bytes());out.extend_from_slice(&0u16.to_le_bytes());out
}
fn report_xlsx(title:&str,subtitle:&str,columns:&[String],rows:&[serde_json::Value])->Vec<u8>{
  let mut all=vec![vec![serde_json::Value::String(title.to_owned())],vec![serde_json::Value::String(subtitle.to_owned())],vec![],columns.iter().map(|s|serde_json::Value::String(s.clone())).collect()];
  for row in rows {all.push(columns.iter().map(|c|row.get(c).cloned().unwrap_or(serde_json::Value::Null)).collect());}
  let mut sheet_name=title.chars().filter(|c|!matches!(c,'['|']'|':'|'*'|'?'|'/'|'\\')).take(31).collect::<String>();if sheet_name.is_empty(){sheet_name="Report".into();}
  let mut widths=String::new();for (index,column) in columns.iter().enumerate(){let longest=rows.iter().take(100).map(|r|r.get(column).map(|v|match v{serde_json::Value::String(s)=>s.chars().count(),serde_json::Value::Null=>0,_=>v.to_string().chars().count()}).unwrap_or(0)).max().unwrap_or(0).max(column.chars().count());widths.push_str(&format!("<col min=\"{}\" max=\"{}\" width=\"{}\" customWidth=\"1\"/>",index+1,index+1,(longest+2).clamp(12,42)));}
  let column_name=|index:usize|{let mut n=index+1;let mut col=String::new();while n>0{col.insert(0,(b'A'+((n-1)%26) as u8) as char);n=(n-1)/26;}col};
  let mut sheet=format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"4\" topLeftCell=\"A5\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews><cols>{widths}</cols><sheetData>");
  for (ri,row) in all.iter().enumerate(){sheet.push_str(&format!("<row r=\"{}\">",ri+1));for (ci,value) in row.iter().enumerate(){if value.is_null()||value.as_str()==Some(""){continue;}let col=column_name(ci);if let Some(number)=value.as_f64(){sheet.push_str(&format!("<c r=\"{col}{}\"><v>{number}</v></c>",ri+1));}else{let text=match value{serde_json::Value::String(s)=>s.clone(),_=>value.to_string()};let v=report_xml(&text);sheet.push_str(&format!("<c r=\"{col}{}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{v}</t></is></c>",ri+1));}}sheet.push_str("</row>");}sheet.push_str(&format!("</sheetData><autoFilter ref=\"A4:{}{}\"/></worksheet>",column_name(columns.len().saturating_sub(1)),rows.len().max(0)+4));
  let workbook=format!("<?xml version=\"1.0\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"{}\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",report_xml(&sheet_name));
  report_zip(vec![("[Content_Types].xml","<?xml version=\"1.0\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>".into()),("_rels/.rels","<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>".into()),("xl/workbook.xml",workbook),("xl/_rels/workbook.xml.rels","<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>".into()),("xl/worksheets/sheet1.xml",sheet)])
}
#[tauri::command(rename="reports:export-csv")]
async fn reports_export_csv(file_name:String,title:String,subtitle:String,columns:Vec<String>,rows:Vec<serde_json::Value>,app:tauri::AppHandle,state:tauri::State<'_,AuthState>,remote:tauri::State<'_,RemoteAuthState>)->Result<serde_json::Value,String>{ report_export_authorized(&app,&state,&remote).await?; let name=report_safe_name(&file_name,"csv");let bytes=report_csv(&title,&subtitle,&columns,&rows).into_bytes();tauri::async_runtime::spawn_blocking(move||{let Some(path)=app.dialog().file().set_title("Export report as CSV").set_file_name(name).add_filter("CSV file", &["csv"]).blocking_save_file() else{return Ok(serde_json::json!({"canceled":true}));};let path=path.into_path().map_err(|e|e.to_string())?;std::fs::write(&path,bytes).map_err(|e|e.to_string())?;Ok(serde_json::json!({"canceled":false,"path":path.to_string_lossy()}))}).await.map_err(|e|e.to_string())? }
#[tauri::command(rename="reports:export-excel")]
async fn reports_export_excel(file_name:String,title:String,subtitle:String,columns:Vec<String>,rows:Vec<serde_json::Value>,app:tauri::AppHandle,state:tauri::State<'_,AuthState>,remote:tauri::State<'_,RemoteAuthState>)->Result<serde_json::Value,String>{
  report_export_authorized(&app,&state,&remote).await?;
  let safe=report_safe_name(&file_name,"xlsx").trim_end_matches(".xlsx").to_owned();
  let bytes=report_xlsx(&title,&subtitle,&columns,&rows);
  if bytes.len()>64*1024*1024 { return Err("Excel export is too large".into()); }
  tauri::async_runtime::spawn_blocking(move || {
    let Some(path)=app.dialog().file().set_title("Export report as Excel").set_file_name(format!("{}.xlsx",if safe.is_empty(){"report"}else{&safe})).add_filter("Excel workbook", &["xlsx"]).blocking_save_file() else { return Ok(serde_json::json!({"canceled":true})); };
    let path=path.into_path().map_err(|e|e.to_string())?;
    std::fs::write(&path,bytes).map_err(|e|e.to_string())?;
    Ok(serde_json::json!({"canceled":false,"path":path.to_string_lossy()}))
  }).await.map_err(|error|error.to_string())?
}

#[tauri::command(rename="company:save")]
fn company_save(value:CompanyProfile,db:tauri::State<'_,OfficeDb>)->Result<CompanyProfile,String>{company_save_impl(value,&db)}
fn company_save_impl(value:CompanyProfile,db:&OfficeDb)->Result<CompanyProfile,String>{let name=required(&value.name,"Company name")?;let profile=CompanyProfile{name,address:value.address.trim().into(),phone:value.phone.trim().into(),fiscal_year:value.fiscal_year.trim().into(),logo_path:value.logo_path.trim().into()};let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM company_profile WHERE id=1 AND trim(name)<>'')",[],|r|r.get(0)).map_err(|e|e.to_string())?;tx.execute("INSERT INTO company_profile(id,name,address,phone,fiscal_year,logo_path) VALUES(1,?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET name=excluded.name,address=excluded.address,phone=excluded.phone,fiscal_year=excluded.fiscal_year,logo_path=excluded.logo_path",rusqlite::params![profile.name,profile.address,profile.phone,profile.fiscal_year,profile.logo_path]).map_err(|e|e.to_string())?;audit(&tx,if exists{"COMPANY_PROFILE_UPDATE"}else{"COMPANY_PROFILE_SAVE"},&profile.name)?;tx.commit().map_err(|e|e.to_string())?;Ok(profile)}

#[tauri::command(rename="locations:save")]
fn locations_save(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<String,String>{locations_save_impl(value, &db)}
fn locations_save_impl(value:serde_json::Value,db:&OfficeDb)->Result<String,String>{let (raw,original)=if let Some(s)=value.as_str(){(s.to_owned(),None)}else{let v:LocationInput=serde_json::from_value(value).map_err(|e|e.to_string())?;(v.name,v.original_name)};let name=required(&raw,"Location name")?.split_whitespace().collect::<Vec<_>>().join(" ");if name.len()>100{return Err("Location name must be 100 characters or fewer".into())}let original=original.unwrap_or_default().trim().to_owned();let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;if !original.is_empty(){let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM locations WHERE name=?1)",[&original],|r|r.get(0)).map_err(|e|e.to_string())?;if !exists{return Err("Location does not exist".into())}let duplicate:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM locations WHERE name=?1 AND name<>?2)",rusqlite::params![name,original],|r|r.get(0)).map_err(|e|e.to_string())?;if duplicate{return Err(format!("Location already exists: {name}"))}tx.execute("UPDATE locations SET name=?1 WHERE name=?2",rusqlite::params![name,original]).map_err(|e|e.to_string())?;for sql in ["UPDATE stock_movements SET location=?1 WHERE location=?2","UPDATE challans SET location=?1 WHERE location=?2","UPDATE stock_transfers SET from_location=?1 WHERE from_location=?2","UPDATE stock_transfers SET to_location=?1 WHERE to_location=?2"]{tx.execute(sql,rusqlite::params![name,original]).map_err(|e|e.to_string())?;}audit(&tx,"LOCATION_RENAME",&format!("{original} → {name}"))?;}else{let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM locations WHERE name=?1)",[&name],|r|r.get(0)).map_err(|e|e.to_string())?;if exists{return Err(format!("Location already exists: {name}"))}tx.execute("INSERT INTO locations(name) VALUES(?1)",[&name]).map_err(|e|e.to_string())?;audit(&tx,"LOCATION_CREATE",&name)?;}tx.commit().map_err(|e|e.to_string())?;Ok(name)}

#[tauri::command(rename="locations:remove")]
fn locations_remove(name:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{locations_remove_impl(name, &db)}
fn locations_remove_impl(name:String,db:&OfficeDb)->Result<(),String>{let name=required(&name,"Location name")?;let n=name.to_lowercase();let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let used:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM stock_movements WHERE lower(trim(location))=?1 UNION ALL SELECT 1 FROM challans WHERE lower(trim(location))=?1 UNION ALL SELECT 1 FROM stock_transfers WHERE lower(trim(from_location))=?1 OR lower(trim(to_location))=?1)",[&n],|r|r.get(0)).map_err(|e|e.to_string())?;if used{return Err("This location has recorded stock or challan activity and cannot be deleted".into())}if tx.execute("DELETE FROM locations WHERE name=?1",[&name]).map_err(|e|e.to_string())?==0{return Err("Location does not exist".into())}audit(&tx,"LOCATION_DELETE",&name)?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename="stock:opening:add")]
fn stock_add_opening(value:OpeningInput,db:tauri::State<'_,OfficeDb>)->Result<OpeningSaved,String>{stock_add_opening_impl(value,&db)}
fn stock_add_opening_impl(value:OpeningInput,db:&OfficeDb)->Result<OpeningSaved,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let item=required(&value.item_code,"Item code")?;let item_rate:Option<f64>=tx.query_row("SELECT purchase_rate FROM items WHERE code=?1",[&item],|r|r.get(0)).optional().map_err(|e|e.to_string())?;let fallback=item_rate.ok_or(format!("Unknown item: {item}"))?;let location=known_location(&tx,&value.location,"Location")?;let quantity=positive(value.quantity,"Opening quantity")?;let _=fallback;let rate=nonnegative(value.rate,"Opening rate")?.round();valid_date(&value.date)?;let amount=quantity*rate;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,'OPENING','OPENING',?2,?3,?4,?5,?6)",rusqlite::params![value.date,item,location,quantity,rate,amount]).map_err(|e|e.to_string())?;audit(&tx,"OPENING_BALANCE_SAVE",&format!("{item} · {location} · {quantity}"))?;tx.commit().map_err(|e|e.to_string())?;Ok(OpeningSaved{item_code:item,location,quantity,rate,amount})}

#[tauri::command(rename="stock:opening:update")]
fn stock_update_opening(value:OpeningInput,db:tauri::State<'_,OfficeDb>)->Result<(),String>{stock_update_opening_impl(value, &db)}
fn stock_update_opening_impl(value:OpeningInput,db:&OfficeDb)->Result<(),String>{let id=value.id.ok_or("Opening balance ID is invalid")?;if id<=0{return Err("Opening balance ID is invalid".into())}let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let old:Option<(String,String,f64)>=tx.query_row("SELECT item_code,location,quantity FROM stock_movements WHERE id=?1 AND type='OPENING'",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;let (old_item,old_loc,old_qty)=old.ok_or("Opening balance does not exist")?;let item=required(&value.item_code,"Item code")?;let found:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE code=?1)",[&item],|r|r.get(0)).map_err(|e|e.to_string())?;if !found{return Err(format!("Unknown item: {item}"))}let location=known_location(&tx,&value.location,"Location")?;let quantity=positive(value.quantity,"Opening quantity")?;let rate=nonnegative(value.rate,"Opening rate")?.round();valid_date(&value.date)?;let old_after=stock_at(&tx,&old_item,&old_loc)?-old_qty;if old_item==item&&old_loc==location{if old_after+quantity<0.0{return Err(format!("Cannot edit opening balance: {item} has downstream stock activity at {location}"))}}else{if old_after<0.0{return Err(format!("Cannot move opening balance: {old_item} has downstream stock activity at {old_loc}"))}if stock_at(&tx,&item,&location)?+quantity<0.0{return Err("Opening balance would make stock negative".into())}}tx.execute("UPDATE stock_movements SET date=?1,item_code=?2,location=?3,quantity=?4,rate=?5,amount=?6 WHERE id=?7 AND type='OPENING'",rusqlite::params![value.date,item,location,quantity,rate,quantity*rate,id]).map_err(|e|e.to_string())?;audit(&tx,"OPENING_BALANCE_UPDATE",&format!("{id} · {item} · {location} · {quantity}"))?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename="stock:opening:remove")]
fn stock_remove_opening(id:i64,db:tauri::State<'_,OfficeDb>)->Result<(),String>{stock_remove_opening_impl(id, &db)}
fn stock_remove_opening_impl(id:i64,db:&OfficeDb)->Result<(),String>{if id<=0{return Err("Opening balance ID is invalid".into())}let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let row:Option<(String,String,f64)>=tx.query_row("SELECT item_code,location,quantity FROM stock_movements WHERE id=?1 AND type='OPENING'",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;let(item,location,quantity)=row.ok_or("Opening balance does not exist")?;if stock_at(&tx,&item,&location)?-quantity<0.0{return Err(format!("Cannot delete opening balance: {item} has downstream stock activity at {location}"))}tx.execute("DELETE FROM stock_movements WHERE id=?1 AND type='OPENING'",[id]).map_err(|e|e.to_string())?;audit(&tx,"OPENING_BALANCE_DELETE",&format!("{id} · {item} · {location}"))?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename="stock:transfer")]
fn stock_transfer(value:TransferInput,db:tauri::State<'_,OfficeDb>)->Result<TransferSaved,String>{stock_transfer_impl(value,&db)}
fn stock_transfer_impl(value:TransferInput,db:&OfficeDb)->Result<TransferSaved,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let item=required(&value.item_code,"Item code")?;let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE code=?1)",[&item],|r|r.get(0)).map_err(|e|e.to_string())?;if !exists{return Err(format!("Unknown item: {item}"))}let from=known_location(&tx,&value.from_location,"Source location")?;let to=known_location(&tx,&value.to_location,"Destination location")?;if from==to{return Err("Source and destination locations must differ".into())}let qty=positive(value.quantity,"Transfer quantity")?;let stored:i64=tx.query_row("SELECT COALESCE((SELECT last_number FROM id_sequences WHERE entity='transfer'),0)",[],|r|r.get(0)).map_err(|e|e.to_string())?;let max:i64=tx.query_row("SELECT COALESCE(MAX(CAST(substr(transfer_id,5) AS INTEGER)),0) FROM stock_transfers WHERE transfer_id LIKE 'TRF-%'",[],|r|r.get(0)).map_err(|e|e.to_string())?;let next=stored.max(max)+1;let id=format!("TRF-{next:05}");tx.execute("INSERT INTO id_sequences(entity,last_number) VALUES('transfer',?1) ON CONFLICT(entity) DO UPDATE SET last_number=excluded.last_number",[next]).map_err(|e|e.to_string())?;let date:String=tx.query_row("SELECT date('now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;let brand=value.brand.trim();let category=value.category.trim();tx.execute("INSERT INTO stock_transfers(transfer_id,transfer_date,item_code,from_location,to_location,quantity,brand,category) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",rusqlite::params![id,date,item,from,to,qty,brand,category]).map_err(|e|e.to_string())?;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,?2,'TRANSFER OUT',?3,?4,?5,0,0)",rusqlite::params![date,id,item,from,-qty]).map_err(|e|e.to_string())?;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,?2,'TRANSFER IN',?3,?4,?5,0,0)",rusqlite::params![date,id,item,to,qty]).map_err(|e|e.to_string())?;audit(&tx,"STOCK_TRANSFER",&format!("{id} · {item} · {qty} · {from} → {to}"))?;tx.commit().map_err(|e|e.to_string())?;Ok(TransferSaved{transfer_id:id,date,item_code:item,from_location:from,to_location:to,quantity:qty,brand:brand.into(),category:category.into()})}

#[tauri::command(rename="stock:transfer:update")]
fn stock_transfer_update(value:TransferUpdateInput,db:tauri::State<'_,OfficeDb>)->Result<(),String>{stock_transfer_update_impl(value,&db)}
fn stock_transfer_update_impl(value:TransferUpdateInput,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let old:Option<(String,String,String,String,f64)>=tx.query_row("SELECT transfer_date,item_code,from_location,to_location,quantity FROM stock_transfers WHERE transfer_id=?1",[&value.transfer_id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional().map_err(|e|e.to_string())?;let(date,old_item,old_from,old_to,old_qty)=old.ok_or("Transfer does not exist")?;let item=required(&value.item_code,"Item code")?;let known:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE code=?1)",[&item],|r|r.get(0)).map_err(|e|e.to_string())?;if !known{return Err(format!("Unknown item: {item}"))}let from=known_location(&tx,&value.from_location,"Source location")?;let to=known_location(&tx,&value.to_location,"Destination location")?;if from==to{return Err("Source and destination locations must differ".into())}let qty=positive(value.quantity,"Transfer quantity")?;tx.execute("DELETE FROM stock_movements WHERE document=?1 AND type IN ('TRANSFER OUT','TRANSFER IN')",[&value.transfer_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM stock_transfers WHERE transfer_id=?1",[&value.transfer_id]).map_err(|e|e.to_string())?;if stock_at(&tx,&item,&from)?<qty{return Err(format!("Insufficient stock for transfer: {item} has {} at {from}",stock_at(&tx,&item,&from)?))}let brand=value.brand.trim();let category=value.category.trim();tx.execute("INSERT INTO stock_transfers(transfer_id,transfer_date,item_code,from_location,to_location,quantity,brand,category) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",rusqlite::params![value.transfer_id,date,item,from,to,qty,brand,category]).map_err(|e|e.to_string())?;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,?2,'TRANSFER OUT',?3,?4,?5,0,0)",rusqlite::params![date,value.transfer_id,item,from,-qty]).map_err(|e|e.to_string())?;tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount) VALUES(?1,?2,'TRANSFER IN',?3,?4,?5,0,0)",rusqlite::params![date,value.transfer_id,item,to,qty]).map_err(|e|e.to_string())?;for (check_item,location) in [(&old_item,&old_from),(&old_item,&old_to),(&item,&from),(&item,&to)]{let balance=stock_at(&tx,check_item,location)?;if balance<0.0{return Err(format!("Cannot update transfer: {check_item} would have negative stock at {location}"))}}audit(&tx,"STOCK_TRANSFER_UPDATE",&format!("{} · {old_item} {old_qty} {old_from} → {old_to}",value.transfer_id))?;tx.commit().map_err(|e|e.to_string())}
#[tauri::command(rename="stock:transfer:remove")]
fn stock_transfer_remove(transfer_id:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{stock_transfer_remove_impl(transfer_id,&db)}
fn stock_transfer_remove_impl(transfer_id:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let(item,from,to):(String,String,String)=tx.query_row("SELECT item_code,from_location,to_location FROM stock_transfers WHERE transfer_id=?1",[&transfer_id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?.ok_or("Transfer does not exist")?;tx.execute("DELETE FROM stock_movements WHERE document=?1 AND type IN ('TRANSFER OUT','TRANSFER IN')",[&transfer_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM stock_transfers WHERE transfer_id=?1",[&transfer_id]).map_err(|e|e.to_string())?;for location in [&from,&to]{let balance=stock_at(&tx,&item,location)?;if balance<0.0{return Err(format!("Cannot delete transfer: {item} would have negative stock at {location}"))}}audit(&tx,"STOCK_TRANSFER_DELETE",&format!("{transfer_id} · {item}"))?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename = "accounts:list")]
fn accounts_list(db: tauri::State<'_, OfficeDb>) -> Result<Vec<Account>, String> {
  let connection = db.0.lock().map_err(|e| e.to_string())?;
  let mut stmt = connection.prepare("SELECT code, description, parent_code, opening_balance, opening_balance_side, phone_no, ntn_number, mobile_no, gst_no, address, bank_name, bank_branch, system_managed FROM accounts ORDER BY rowid").map_err(|e| e.to_string())?;
  let mut accounts=stmt.query_map([], |r| Ok(Account { code:r.get(0)?, description:r.get(1)?, parent_code:r.get(2)?, opening_balance:r.get(3)?, opening_balance_side:r.get(4)?, closing_balance:0.0, phone_no:r.get(5)?, ntn_number:r.get(6)?, mobile_no:r.get(7)?, gst_no:r.get(8)?, address:r.get(9)?, bank_name:r.get(10)?, bank_branch:r.get(11)?, system_managed:r.get(12)? })).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
  drop(stmt);
  for account in &mut accounts { account.closing_balance=account_closing_balance(&connection,account)?; }
  Ok(accounts)
}

#[tauri::command(rename = "items:list")]
fn items_list(db: tauri::State<'_, OfficeDb>) -> Result<Vec<Item>, String> {
  let connection = db.0.lock().map_err(|e| e.to_string())?;
  let mut stmt = connection.prepare("SELECT i.code,i.description,i.unit,i.item_rate,i.sale_rate,i.purchase_rate,COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.item_code=i.code),0) FROM items i ORDER BY i.code").map_err(|e| e.to_string())?;
  let rows = stmt.query_map([], |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,f64>(3)?,r.get::<_,f64>(4)?,r.get::<_,f64>(5)?,r.get::<_,f64>(6)?))).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
  rows.into_iter().map(|(code,description,unit,item_rate,sale_rate,purchase_rate,stock_quantity)| {
    let get = |table: &str, col: &str| -> Result<Vec<String>, String> { let sql=format!("SELECT {col} FROM {table} WHERE item_code=?1 ORDER BY {col} COLLATE NOCASE"); let mut s=connection.prepare(&sql).map_err(|e|e.to_string())?; s.query_map([&code],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string()) };
    let mut brands=get("item_brand_assignments","brand")?; let mut categories=get("item_category_assignments","category")?;
    if brands.is_empty() { let value:String=connection.query_row("SELECT brand FROM items WHERE code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?; if !value.trim().is_empty(){brands.push(value)} }
    if categories.is_empty() { let value:String=connection.query_row("SELECT category FROM items WHERE code=?1",[&code],|r|r.get(0)).map_err(|e|e.to_string())?; if !value.trim().is_empty(){categories.push(value)} }
    let stock_breakdown=item_stock_breakdown(&connection,&code)?;
    Ok(Item{code,description,unit,item_rate,sale_rate,purchase_rate,stock_quantity,brands,categories,stock_breakdown})
  }).collect()
}

fn challans_list_with_connection(kind: Option<String>, c: &Connection) -> Result<Vec<Challan>, String> {
 let mut s=c.prepare("SELECT number,type,date,description,party,location,add_on,reduction,total,COALESCE(due_date,''),'UNPAID',COALESCE(voucher_number,''),0 FROM challans WHERE (?1 IS NULL OR type=?1) ORDER BY date DESC,number DESC").map_err(|e|e.to_string())?;
 let docs=s.query_map([kind.as_deref()],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,f64>(8)?,r.get::<_,String>(9)?,r.get::<_,String>(10)?,r.get::<_,String>(11)?,r.get::<_,f64>(12)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
 docs.into_iter().map(|(number,kind,date,description,party,location,add_on,reduction,total,due_date,payment_status,voucher_number,paid_amount)| { let mut ls=c.prepare("SELECT cl.line_number,COALESCE(cl.item_code,''),cl.item_label,cl.quantity,cl.rate,cl.purchase_rate,CASE WHEN cl.rate>0 THEN CASE WHEN c.type='PURCHASE' THEN cl.purchase_rate*100.0/cl.rate-100 ELSE cl.sale_rate*100.0/cl.rate-100 END ELSE 0 END,cl.sale_rate,cl.amount,cl.discount_percent,cl.discount_amount,cl.brand,cl.category,COALESCE(NULLIF(cl.unit,''),(SELECT unit FROM items WHERE code=cl.item_code),'Unit') FROM challan_lines cl JOIN challans c ON c.number=cl.challan_number WHERE cl.challan_number=?1 ORDER BY cl.line_number").map_err(|e|e.to_string())?; let lines=ls.query_map([&number],|r|Ok(ChallanLine{line_number:r.get(0)?,item_code:r.get(1)?,item_label:r.get(2)?,quantity:r.get(3)?,rate:r.get(4)?,purchase_rate:r.get(5)?,additional_rate_percent:r.get(6)?,sale_rate:r.get(7)?,amount:r.get(8)?,discount_percent:r.get(9)?,discount_amount:r.get(10)?,brand:r.get(11)?,category:r.get(12)?,unit:r.get(13)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?; Ok(Challan{number,kind,date,description,party,location,add_on,reduction,total,due_date,payment_status,paid_amount,remaining_amount:total-paid_amount,voucher_number,lines}) }).collect()
}
fn challans_list_impl(kind: Option<String>, db: &OfficeDb) -> Result<Vec<Challan>, String> {
 let c=db.0.lock().map_err(|e|e.to_string())?;
 challans_list_with_connection(kind,&c)
}
#[tauri::command(rename = "challans:list")]
fn challans_list(kind: Option<String>, db: tauri::State<'_, OfficeDb>) -> Result<Vec<Challan>, String> { challans_list_impl(kind, &db) }

#[derive(Clone)]
struct NormalizedChallanLine { item_code: Option<String>, item_label: Option<String>, quantity: f64, rate: f64, purchase_rate: f64, purchase_percent: f64, sale_rate: f64, sale_percent: f64, discount_percent: f64, discount_amount: f64, brand: String, category: String, unit: String, amount: f64 }
fn normalize_challan_line(tx: &rusqlite::Transaction<'_>, line: &ChallanInputLine, kind: &str, number: &str, index: usize) -> Result<NormalizedChallanLine, String> {
 let code=line.item_code.as_deref().unwrap_or("").trim().to_owned(); let label=line.item_label.as_deref().unwrap_or("").trim().to_owned();
 let item=if code.is_empty(){None}else{tx.query_row("SELECT sale_rate,purchase_rate,item_rate,unit FROM items WHERE code=?1",[&code],|r|Ok((r.get::<_,f64>(0)?,r.get::<_,f64>(1)?,r.get::<_,f64>(2)?,r.get::<_,String>(3)?))).optional().map_err(|e|e.to_string())?};
 if !code.is_empty()&&item.is_none(){return Err(format!("Unknown item: {code}"))} if code.is_empty()&&label.is_empty(){return Err("Choose a catalog item or enter a line label".into())}
 let quantity=positive(line.quantity,"Quantity")?; let rate=nonnegative(line.rate.unwrap_or_else(||item.as_ref().map(|x|if kind=="PURCHASE"{x.1}else{x.0}).unwrap_or(0.0)),"Item rate")?;
 let additional=line.additional_rate_percent.map(|v|if v.is_finite()&&v>=-100.0&&v<=1000.0{Ok(v)}else{Err("Additional rate must be between -100 and 1000 percent".to_string())}).transpose()?;
 let discount_percent=if let Some(v)=line.discount_percent{if !v.is_finite()||v<0.0||v>100.0{return Err("Discount percent must be between 0 and 100".into())}v}else{(-additional.unwrap_or(0.0)).max(0.0)};
 let purchase_rate=nonnegative(if kind=="PURCHASE"&&additional.is_some(){rate*(100.0+additional.unwrap())/100.0}else if kind=="SALE"{line.purchase_rate.or(item.as_ref().map(|x|x.2)).unwrap_or(0.0)}else{line.purchase_rate.or(item.as_ref().map(|x|x.1)).unwrap_or(rate)},"Purchase rate")?;
 let sale_rate=nonnegative(if kind=="SALE"&&additional.is_some(){rate*(100.0+additional.unwrap())/100.0}else{line.sale_rate.or(item.as_ref().map(|x|x.0)).unwrap_or(rate)},"Sale rate")?;
 let discount_amount=nonnegative(line.discount_amount.unwrap_or(rate*discount_percent/100.0),"Discount amount")?; if discount_amount>rate{return Err("Per-item discount cannot exceed item rate".into())}
 let expected_amount=quantity*(rate-discount_amount); let amount=nonnegative(line.amount.unwrap_or(expected_amount),"Applied amount")?; if (amount-expected_amount).abs()>1e-8{audit(tx,"CHALLAN_AMOUNT_WARNING",&format!("{number} · line {} · applied {amount} · expected {expected_amount}",index+1))?;}
 let unit=line.unit.as_deref().filter(|value|!value.trim().is_empty()).map(str::to_owned).or_else(||item.as_ref().map(|value|value.3.clone())).unwrap_or_else(||"Unit".to_owned());
 Ok(NormalizedChallanLine{item_code:if code.is_empty(){None}else{Some(code)},item_label:if label.is_empty(){None}else{Some(label)},quantity,rate,purchase_rate,purchase_percent:if rate>0.0{purchase_rate*100.0/rate}else{0.0},sale_rate,sale_percent:if rate>0.0{sale_rate*100.0/rate}else{0.0},discount_percent,discount_amount,brand:line.brand.clone().unwrap_or_default(),category:line.category.clone().unwrap_or_default(),unit,amount})
}
fn insert_challan_lines(tx:&rusqlite::Transaction<'_>, number:&str, date:&str, kind:&str, location:&str, lines:&[NormalizedChallanLine])->Result<(),String>{
 for (i,l) in lines.iter().enumerate(){tx.execute("INSERT INTO challan_lines(challan_number,line_number,item_code,item_label,quantity,rate,amount,purchase_rate,purchase_rate_percent,sale_rate,sale_rate_percent,discount_percent,discount_amount,brand,category,unit) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",rusqlite::params![number,(i+1) as i64,l.item_code,l.item_label,l.quantity,l.rate,l.amount,l.purchase_rate,l.purchase_percent,l.sale_rate,l.sale_percent,l.discount_percent,l.discount_amount,l.brand,l.category,l.unit]).map_err(|e|e.to_string())?; if let Some(code)=&l.item_code{let qty=if kind=="PURCHASE"{l.quantity}else{-l.quantity};tx.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount,brand,category) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",rusqlite::params![date,number,kind,code,location,qty,l.amount/l.quantity,qty.signum()*l.amount,l.brand,l.category]).map_err(|e|e.to_string())?;}}
 Ok(())
}
fn challan_dto(number:String,kind:String,date:String,description:String,party:String,location:String,add_on:f64,reduction:f64,due_date:String,payment_status:String,paid_amount:f64,voucher_number:String,lines:Vec<NormalizedChallanLine>)->Challan{let total: f64=lines.iter().map(|l|l.amount).sum::<f64>()+add_on-reduction;Challan{number,kind:kind.clone(),date,description,party,location,add_on,reduction,total,due_date,payment_status,paid_amount,remaining_amount:total-paid_amount,voucher_number,lines:lines.into_iter().enumerate().map(|(i,l)|ChallanLine{line_number:(i+1) as i64,item_code:l.item_code.unwrap_or_default(),item_label:l.item_label,quantity:l.quantity,rate:l.rate,purchase_rate:l.purchase_rate,additional_rate_percent:if l.rate>0.0{(if kind=="PURCHASE"{l.purchase_rate}else{l.sale_rate})*100.0/l.rate-100.0}else{0.0},sale_rate:l.sale_rate,amount:l.amount,discount_percent:l.discount_percent,discount_amount:l.discount_amount,brand:l.brand,category:l.category,unit:l.unit}).collect()}}
fn challans_post_impl(value:ChallanInput,db:&OfficeDb)->Result<Challan,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let kind=value.kind.unwrap_or_default().to_uppercase();if kind!="PURCHASE"&&kind!="SALE"{return Err("Challan type must be Purchase or Sale".into())}let number=required(&value.number,"Challan number")?;let date=required(&value.date,"Challan date")?;valid_date(&date).map_err(|_|"Date must be a real date in yyyy-MM-dd format".to_string())?;let description=value.description.unwrap_or_default().trim().to_owned();let party=required(&value.party,"Party")?;let location=known_location(&tx,&value.location,"Location")?;if value.lines.is_empty(){return Err("Add at least one item line".into())}let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM challans WHERE number=?1)",[&number],|r|r.get(0)).map_err(|e|e.to_string())?;if exists{return Err(format!("Challan number already exists: {number}"))}let lines=value.lines.iter().enumerate().map(|(i,l)|normalize_challan_line(&tx,l,&kind,&number,i)).collect::<Result<Vec<_>,_>>()?;let add_on=nonnegative(value.add_on.unwrap_or(0.0),"Add on")?;let reduction=nonnegative(value.reduction.unwrap_or(0.0),"Reduction")?;let line_total:f64=lines.iter().map(|l|l.amount).sum();if reduction>line_total+add_on{return Err("Reduction cannot exceed the challan total after add on".into())}let total=line_total+add_on-reduction;let due_date=due_date_for(&tx,&date,value.due_date.as_deref())?;tx.execute("INSERT INTO challans(number,type,date,description,party,location,total,add_on,reduction,due_date,payment_status,voucher_number) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'UNPAID','')",rusqlite::params![number,kind,date,description,party,location,total,add_on,reduction,due_date]).map_err(|e|e.to_string())?;insert_challan_lines(&tx,&number,&date,&kind,&location,&lines)?;let voucher_number=String::new();tx.execute("UPDATE challans SET due_date=?1 WHERE number=?2",rusqlite::params![due_date,number]).map_err(|e|e.to_string())?;audit(&tx,"CHALLAN_POST",&number)?;tx.commit().map_err(|e|e.to_string())?;Ok(challan_dto(number,kind,date,description,party,location,add_on,reduction,due_date,"UNPAID".into(),0.0,voucher_number,lines))}
#[tauri::command(rename="challans:post")]
fn challans_post(value:ChallanInput,db:tauri::State<'_,OfficeDb>)->Result<Challan,String>{challans_post_impl(value,&db)}
#[tauri::command(rename="challans:update")]
fn challans_update(value:ChallanInput,db:tauri::State<'_,OfficeDb>)->Result<Challan,String>{challans_update_impl(value,&db)}
fn challans_update_impl(value:ChallanInput,db:&OfficeDb)->Result<Challan,String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let number=required(&value.number,"Challan number")?;let old:Option<(String,String,String,String,String,f64,f64,String)>=tx.query_row("SELECT type,date,description,party,location,add_on,reduction,COALESCE(due_date,'') FROM challans WHERE number=?1",[&number],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?))).optional().map_err(|e|e.to_string())?;let(kind,old_date,old_desc,old_party,old_location,old_add_on,old_reduction,old_due_date)=old.ok_or("Challan does not exist")?;if value.kind.as_deref().is_some_and(|k|k.to_uppercase()!=kind){return Err("A challan cannot be changed from purchase to sale or vice versa".into())}
 let current_lines={let mut s=tx.prepare("SELECT COALESCE(item_code,''),COALESCE(item_label,''),quantity,rate,purchase_rate,CASE WHEN rate>0 THEN CASE WHEN ?1='PURCHASE' THEN purchase_rate*100.0/rate-100 ELSE sale_rate*100.0/rate-100 END ELSE 0 END,sale_rate,amount,discount_percent,discount_amount,brand,category FROM challan_lines WHERE challan_number=?2 ORDER BY line_number").map_err(|e|e.to_string())?;let rows=s.query_map(rusqlite::params![kind,number],|r|Ok(serde_json::json!([r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,f64>(2)?,r.get::<_,f64>(3)?,r.get::<_,f64>(4)?,r.get::<_,f64>(5)?,r.get::<_,f64>(6)?,r.get::<_,f64>(7)?,r.get::<_,f64>(8)?,r.get::<_,f64>(9)?,r.get::<_,String>(10)?,r.get::<_,String>(11)?]))).map_err(|e|e.to_string())?;rows.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};
 let proposed=serde_json::json!({"date":value.date,"description":value.description.clone().unwrap_or_default().trim(),"party":value.party,"location":value.location,"addOn":value.add_on.unwrap_or(0.0),"reduction":value.reduction.unwrap_or(0.0),"dueDate":value.due_date.clone().unwrap_or_default(),"lines":value.lines.iter().map(|l|serde_json::json!([l.item_code.as_deref().unwrap_or(""),l.item_label.as_deref().unwrap_or(""),l.quantity,l.rate.unwrap_or(0.0),l.purchase_rate.unwrap_or(0.0),l.additional_rate_percent.unwrap_or(0.0),l.sale_rate.unwrap_or(0.0),l.amount.unwrap_or(0.0),l.discount_percent.unwrap_or(0.0),l.discount_amount.unwrap_or(0.0),l.brand.as_deref().unwrap_or(""),l.category.as_deref().unwrap_or(""),l.unit.as_deref().unwrap_or("")])).collect::<Vec<_>>()});let current=serde_json::json!({"date":old_date,"description":old_desc,"party":old_party,"location":old_location,"addOn":old_add_on,"reduction":old_reduction,"dueDate":old_due_date,"lines":current_lines.iter().map(|x|{let a=x.as_array().unwrap();serde_json::json!([a[0],a[1],a[2],a[3],a[4],a[5],a[6],a[7],a[8],a[9],a[10],a[11]])}).collect::<Vec<_>>()});let baseline_lines=|v:&serde_json::Value|->serde_json::Value{serde_json::Value::Array(v.as_array().into_iter().flatten().map(|l|serde_json::json!([l.get("itemCode").or_else(||l.get("item_code")).and_then(|x|x.as_str()).unwrap_or(""),l.get("itemLabel").or_else(||l.get("item_label")).and_then(|x|x.as_str()).unwrap_or(""),l.get("quantity").and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("rate").and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("purchaseRate").or_else(||l.get("purchase_rate")).and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("additionalRatePercent").or_else(||l.get("additional_rate_percent")).and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("saleRate").or_else(||l.get("sale_rate")).and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("amount").and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("discountPercent").or_else(||l.get("discount_percent")).and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("discountAmount").or_else(||l.get("discount_amount")).and_then(|x|x.as_f64()).unwrap_or(0.0),l.get("brand").and_then(|x|x.as_str()).unwrap_or(""),l.get("category").and_then(|x|x.as_str()).unwrap_or("")])).collect())};let mut merged=proposed.clone();if let Some(base)=&value.__baseline{let fields=["date","description","party","location","addOn","reduction","dueDate","lines"];let mut conflicts=Vec::new();for key in fields{let b=if key=="lines"{baseline_lines(base.get(key).unwrap_or(&serde_json::Value::Null))}else{base.get(key).cloned().unwrap_or(serde_json::Value::Null)};let latest=current.get(key).cloned().unwrap_or(serde_json::Value::Null);let submitted=proposed.get(key).cloned().unwrap_or(serde_json::Value::Null);let norm=|v:&serde_json::Value|serde_json::to_string(v).unwrap_or_default();let changed_here=norm(&submitted)!=norm(&b);let changed_there=norm(&latest)!=norm(&b);if changed_here&&changed_there&&norm(&submitted)!=norm(&latest){conflicts.push(key)}else if !changed_here&&changed_there{merged[key]=latest}}if !conflicts.is_empty(){return Err(format!("This challan has newer changes from another user ({}). Reopen it and apply your changes again.",conflicts.join(", ")))}}
 let date=required(merged["date"].as_str().unwrap_or(""),"Challan date")?;valid_date(&date).map_err(|_|"Date must be a real date in yyyy-MM-dd format".to_string())?;let description=merged["description"].as_str().unwrap_or("").trim().to_owned();let party=required(merged["party"].as_str().unwrap_or(""),"Party")?;let location=known_location(&tx,merged["location"].as_str().unwrap_or(""),"Location")?;let add_on=nonnegative(merged["addOn"].as_f64().unwrap_or(0.0),"Add on")?;let reduction=nonnegative(merged["reduction"].as_f64().unwrap_or(0.0),"Reduction")?;let input_lines=merged["lines"].as_array().ok_or("Challan lines are invalid")?.iter().map(|v|{let a=v.as_array().ok_or("Challan line is invalid")?;Ok(ChallanInputLine{item_code:a[0].as_str().filter(|x|!x.is_empty()).map(str::to_owned),item_label:a[1].as_str().filter(|x|!x.is_empty()).map(str::to_owned),quantity:a[2].as_f64().unwrap_or(0.0),rate:a[3].as_f64(),purchase_rate:a[4].as_f64(),additional_rate_percent:a[5].as_f64(),sale_rate:a[6].as_f64(),amount:a[7].as_f64(),discount_percent:a[8].as_f64(),discount_amount:a[9].as_f64(),brand:a[10].as_str().map(str::to_owned),category:a[11].as_str().map(str::to_owned),unit:a.get(12).and_then(|v|v.as_str()).map(str::to_owned)})}).collect::<Result<Vec<_>,String>>()?;if input_lines.is_empty(){return Err("Add at least one item line".into())}
 tx.execute("DELETE FROM stock_movements WHERE document=?1",[&number]).map_err(|e|e.to_string())?;let lines=input_lines.iter().enumerate().map(|(i,l)|normalize_challan_line(&tx,l,&kind,&number,i)).collect::<Result<Vec<_>,_>>()?;let line_total:f64=lines.iter().map(|l|l.amount).sum();if reduction>line_total+add_on{return Err("Reduction cannot exceed the challan total after add on".into())}let total=line_total+add_on-reduction;let due_date=due_date_for(&tx,&date,merged["dueDate"].as_str())?;tx.execute("UPDATE challans SET date=?1,description=?2,party=?3,location=?4,total=?5,add_on=?6,reduction=?7,due_date=?8 WHERE number=?9",rusqlite::params![date,description,party,location,total,add_on,reduction,due_date,number]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM challan_lines WHERE challan_number=?1",[&number]).map_err(|e|e.to_string())?;insert_challan_lines(&tx,&number,&date,&kind,&location,&lines)?;let voucher_number:String=tx.query_row("SELECT COALESCE(voucher_number,'') FROM challans WHERE number=?1",[&number],|r|r.get(0)).map_err(|e|e.to_string())?;let paid_amount=0.0;let payment_status="UNPAID".to_owned();audit(&tx,"CHALLAN_UPDATE",&number)?;tx.commit().map_err(|e|e.to_string())?;Ok(challan_dto(number,kind,date,description,party,location,add_on,reduction,due_date,payment_status,paid_amount,voucher_number,lines))}
#[tauri::command(rename="challans:remove")]
fn challans_remove(number:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{challans_remove_impl(number,&db)}
fn challans_remove_impl(number:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let number=required(&number,"Challan number")?;let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM challans WHERE number=?1)",[&number],|r|r.get(0)).map_err(|e|e.to_string())?;if !exists{return Err("Challan does not exist".into())}tx.execute("DELETE FROM stock_movements WHERE document=?1",[&number]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM challan_lines WHERE challan_number=?1",[&number]).map_err(|e|e.to_string())?;if tx.execute("DELETE FROM challans WHERE number=?1",[&number]).map_err(|e|e.to_string())?==0{return Err("Challan does not exist".into())}audit(&tx,"CHALLAN_DELETE",&number)?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename = "cheques:list")]
fn cheques_list(db: tauri::State<'_, OfficeDb>) -> Result<Vec<Cheque>, String> { let c=db.0.lock().map_err(|e|e.to_string())?; let mut s=c.prepare("SELECT ch.number,ch.received_date,ch.cheque_date,ch.party,ch.amount,ch.status,COALESCE(ch.manual_id,''),ch.direction,ch.bank_account_code,COALESCE(a.bank_name,a.description,''),COALESCE(a.bank_branch,''),ch.bank_account_number,ch.cleared_date FROM cheques ch LEFT JOIN accounts a ON a.code=ch.bank_account_code ORDER BY ch.cheque_date DESC,ch.number DESC").map_err(|e|e.to_string())?; s.query_map([],|r|Ok(Cheque{number:r.get(0)?,received_date:r.get(1)?,date:r.get(2)?,party:r.get(3)?,amount:r.get(4)?,status:r.get(5)?,check_number:r.get(6)?,direction:r.get(7)?,bank_account_code:r.get(8)?,bank_name:r.get(9)?,bank_branch:r.get(10)?,bank_account_number:r.get(11)?,cleared_date:r.get(12)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string()) }

#[tauri::command(rename = "vouchers:list")]
fn vouchers_list(db: tauri::State<'_, OfficeDb>) -> Result<Vec<Voucher>, String> { let c=db.0.lock().map_err(|e|e.to_string())?; let mut s=c.prepare("SELECT number,date,COALESCE(narration,''),COALESCE(reference,''),voucher_type,payment_method,cheque_number,COALESCE(is_auto,0),COALESCE(source_challan,'') FROM vouchers ORDER BY date DESC,number DESC").map_err(|e|e.to_string())?; let heads=s.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get::<_,String>(5)?,r.get::<_,String>(6)?,r.get::<_,i64>(7)?,r.get::<_,String>(8)?))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?; heads.into_iter().map(|(number,date,narration,reference,kind,payment_method,cheque_number,is_auto,source_challan)|{let mut q=c.prepare("SELECT line_number,account_code,debit,credit,payment_method,cheque_number,narration,system_generated FROM voucher_lines WHERE voucher_number=?1 ORDER BY line_number").map_err(|e|e.to_string())?;let lines=q.query_map([&number],|r|Ok(VoucherLine{line_number:r.get(0)?,account_code:r.get(1)?,debit:r.get(2)?,credit:r.get(3)?,payment_method:r.get(4)?,cheque_number:r.get(5)?,narration:r.get(6)?,system_generated:r.get(7)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;let allocations={let mut a=c.prepare("SELECT challan_number,allocated_amount FROM payment_allocations WHERE voucher_number=?1 AND reversed=0 ORDER BY challan_number").map_err(|e|e.to_string())?;a.query_map([&number],|r|Ok(AllocationInput{challan_number:r.get(0)?,allocated_amount:r.get(1)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?};Ok(Voucher{number,date,narration:Some(narration),reference:Some(reference),kind,payment_method,cheque_number,is_auto:is_auto!=0,source_challan,allocations,lines})}).collect() }

fn cheque_value(tx:&rusqlite::Transaction<'_>, number:&str)->Result<Option<serde_json::Value>,String>{
 tx.query_row("SELECT number,received_date,cheque_date AS date,party,amount,status,COALESCE(manual_id,'') AS checkNumber,direction,bank_account_code AS bankAccountCode,bank_account_number AS bankAccountNumber,cleared_date AS clearedDate FROM cheques WHERE number=?1",[number],|r|Ok(serde_json::json!({"number":r.get::<_,String>(0)?,"receivedDate":r.get::<_,String>(1)?,"date":r.get::<_,String>(2)?,"party":r.get::<_,String>(3)?,"amount":r.get::<_,f64>(4)?,"status":r.get::<_,String>(5)?,"checkNumber":r.get::<_,String>(6)?,"direction":r.get::<_,String>(7)?,"bankAccountCode":r.get::<_,String>(8)?,"bankAccountNumber":r.get::<_,String>(9)?,"clearedDate":r.get::<_,String>(10)?}))).optional().map_err(|e|e.to_string())
}

#[tauri::command(rename="cheques:save")]
fn cheques_save(value:ChequeInput,db:tauri::State<'_,OfficeDb>)->Result<Cheque,String>{cheques_save_impl(value, &db)}
fn cheques_save_impl(value:ChequeInput,db:&OfficeDb)->Result<Cheque,String>{
 let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;
 let number=required(&value.number,"Cheque number")?;let existing=cheque_value(&tx,&number)?;
 let automatic_bank=value.bank_name.is_some();let bank_name=value.bank_name.clone().unwrap_or_default().trim().to_owned();let bank_branch=value.bank_branch.clone().unwrap_or_default().trim().to_owned();let account_code=value.bank_account_code.clone().unwrap_or_default().trim().to_owned();
 let mut proposed=serde_json::json!({"number":number,"receivedDate":value.received_date.unwrap_or_default(),"date":required(&value.date,"Cheque date")?,"party":required(&value.party,"Party")?,"amount":positive(value.amount,"Amount")?,"status":value.status.trim().to_uppercase(),"checkNumber":value.check_number.unwrap_or_default(),"direction":value.direction.unwrap_or_default().to_uppercase(),"bankAccountCode":account_code,"bankAccountNumber":value.bank_account_number.unwrap_or_default(),"clearedDate":value.cleared_date.unwrap_or_default()});
 if value.__baseline.is_some(){proposed=merge_fields(existing.clone(),value.__baseline.as_ref(),proposed,&[("receivedDate",false),("date",false),("party",false),("amount",true),("status",false),("checkNumber",false),("direction",false),("bankAccountCode",false),("bankAccountNumber",false),("clearedDate",false)],"cheque")?}
 let status=proposed["status"].as_str().unwrap_or("").to_owned();if !["PENDING","CLEARED","BOUNCED"].contains(&status.as_str()){return Err("Cheque status is not supported".into())}valid_date(proposed["date"].as_str().unwrap_or("")).map_err(|_|"Cheque date must be a real date in yyyy-MM-dd format".to_owned())?;
 let selected=if automatic_bank{let name=required(&bank_name,"Bank name")?;let parent:Option<String>=tx.query_row("SELECT bank.code FROM accounts bank JOIN accounts assets ON assets.code=bank.parent_code WHERE lower(bank.description)='banks' AND lower(assets.description)='assets' ORDER BY bank.code LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;let parent=if let Some(parent)=parent{parent}else{let assets:Option<String>=tx.query_row("SELECT code FROM accounts WHERE lower(description)='assets' ORDER BY code LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;let assets=assets.ok_or("Create the Assets account before adding bank details")?;let code=account_code_next(&tx,&assets)?;tx.execute("INSERT INTO accounts(code,description,parent_code,system_managed) VALUES(?1,'BANKS',?2,1)",rusqlite::params![code,assets]).map_err(|e|e.to_string())?;audit(&tx,"BANK_GROUP_AUTO_CREATE",&code)?;code};let found:Option<String>=tx.query_row("SELECT code FROM accounts WHERE parent_code=?1 AND (bank_name=?2 COLLATE NOCASE OR (bank_name='' AND description=?2 COLLATE NOCASE)) AND bank_branch=?3 COLLATE NOCASE ORDER BY system_managed DESC, code LIMIT 1",rusqlite::params![parent,name,bank_branch],|r|r.get(0)).optional().map_err(|e|e.to_string())?;if let Some(code)=found{code}else{let branchless:Option<String>=if bank_branch.is_empty(){None}else{tx.query_row("SELECT a.code FROM accounts a WHERE a.parent_code=?1 AND (a.bank_name=?2 COLLATE NOCASE OR (a.bank_name='' AND a.description=?2 COLLATE NOCASE)) AND a.bank_branch='' AND a.opening_balance=0 AND NOT EXISTS(SELECT 1 FROM accounts c WHERE c.parent_code=a.code) AND NOT EXISTS(SELECT 1 FROM voucher_lines vl WHERE vl.account_code=a.code) AND NOT EXISTS(SELECT 1 FROM cheques ch WHERE ch.bank_account_code=a.code OR ch.party=a.code) AND NOT EXISTS(SELECT 1 FROM banks b WHERE b.ledger_account_code=a.code) AND NOT EXISTS(SELECT 1 FROM challans cl WHERE cl.party=a.code) ORDER BY a.code LIMIT 1",rusqlite::params![parent,name],|r|r.get(0)).optional().map_err(|e|e.to_string())?};let description=if bank_branch.is_empty(){name.to_owned()}else{format!("{name} — {bank_branch}")};if let Some(code)=branchless{tx.execute("UPDATE accounts SET description=?2,bank_name=?3,bank_branch=?4 WHERE code=?1",rusqlite::params![code,description,name,bank_branch]).map_err(|e|e.to_string())?;audit(&tx,"BANK_ACCOUNT_BRANCH_ATTACH",&code)?;code}else{let code=account_code_next(&tx,&parent)?;tx.execute("INSERT INTO accounts(code,description,parent_code,opening_balance,opening_balance_side,account_type,bank_name,bank_branch,system_managed) VALUES(?1,?2,?3,0,'DEBIT','UNCLASSIFIED',?4,?5,1)",rusqlite::params![code,description,parent,name,bank_branch]).map_err(|e|e.to_string())?;audit(&tx,"BANK_ACCOUNT_AUTO_CREATE",&code)?;code}}}else{required(proposed["bankAccountCode"].as_str().unwrap_or(""),"Cash or bank account")?};
 proposed["bankAccountCode"]=serde_json::json!(selected);
 let selected_is_cash_bank:bool=tx.query_row("WITH RECURSIVE bank_accounts(code) AS (SELECT child.code FROM accounts child JOIN accounts root ON root.code=child.parent_code JOIN accounts assets ON assets.code=root.parent_code WHERE lower(root.description)='banks' AND lower(assets.description)='assets' UNION ALL SELECT child.code FROM accounts child JOIN bank_accounts parent ON child.parent_code=parent.code) SELECT EXISTS(SELECT 1 FROM bank_accounts WHERE code=?1)",[&selected],|r|r.get(0)).map_err(|e|e.to_string())?;
 if !selected_is_cash_bank{return Err("Select an account under Assets / BANKS in Chart of Accounts".into())}
 if !automatic_bank{tx.execute("UPDATE accounts SET bank_name=COALESCE(?2,bank_name),bank_branch=COALESCE(?3,bank_branch) WHERE code=?1",rusqlite::params![selected,value.bank_name.as_deref(),value.bank_branch.as_deref()]).map_err(|e|e.to_string())?;}
 if status=="CLEARED"{let direction=proposed["direction"].as_str().unwrap_or("");if !["PAYMENT","RECEIPT"].contains(&direction){return Err("Choose whether this cleared cheque is a payment or receipt".into())}for (code,msg) in [(proposed["party"].as_str().unwrap_or(""),"The cheque party must be a Chart of Accounts account"),(selected.as_str(),"Select an account from Cash & Banks")]{if !tx.query_row("SELECT EXISTS(SELECT 1 FROM accounts WHERE code=?1)",[code],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err(msg.into())}}valid_date(proposed["clearedDate"].as_str().unwrap_or("")).map_err(|_|"Enter a real cheque clearing date in yyyy-MM-dd format".to_owned())?;proposed["bankAccountCode"]=serde_json::json!(selected);}
 // Older SQLite databases retain a foreign key from cheques.bank_code to banks.code.
 // Keep a small compatibility row for the selected Chart of Accounts bank so new
 // cheque saves satisfy that constraint while bank_account_code remains canonical.
 let account_bank_name:String=tx.query_row("SELECT COALESCE(NULLIF(bank_name,''),description) FROM accounts WHERE code=?1",[&selected],|r|r.get(0)).map_err(|e|e.to_string())?;
 let bank: String=if let Some(code)=tx.query_row("SELECT code FROM banks WHERE ledger_account_code=?1 ORDER BY code LIMIT 1",[&selected],|r|r.get::<_,String>(0)).optional().map_err(|e|e.to_string())?{code}else{
  let base=format!("TAURI-{selected}");let mut code=base.clone();let mut suffix=1;while tx.query_row("SELECT EXISTS(SELECT 1 FROM banks WHERE code=?1)",[&code],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{code=format!("{base}-{suffix}");suffix+=1;}
  tx.execute("INSERT INTO banks(code,name,account_number,opening_balance,address,phone,ledger_account_code) VALUES(?1,?2,'',0,'','',?3)",rusqlite::params![code,account_bank_name,selected]).map_err(|e|e.to_string())?;
  audit(&tx,"CHEQUE_BANK_COMPAT_CREATE",&code)?;code
 };
 let previous=existing.as_ref().and_then(|x|x["status"].as_str());tx.execute("INSERT INTO cheques(number,bank_code,received_date,cheque_date,party,amount,status,manual_id,direction,bank_account_code,bank_account_number,cleared_date) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) ON CONFLICT(number) DO UPDATE SET bank_code=excluded.bank_code,received_date=excluded.received_date,cheque_date=excluded.cheque_date,party=excluded.party,amount=excluded.amount,status=excluded.status,manual_id=excluded.manual_id,direction=excluded.direction,bank_account_code=excluded.bank_account_code,bank_account_number=excluded.bank_account_number,cleared_date=excluded.cleared_date",rusqlite::params![number,bank,proposed["receivedDate"].as_str().unwrap_or(""),proposed["date"].as_str().unwrap_or(""),proposed["party"].as_str().unwrap_or(""),proposed["amount"].as_f64().unwrap_or(0.0),status,proposed["checkNumber"].as_str().unwrap_or(""),proposed["direction"].as_str().unwrap_or(""),proposed["bankAccountCode"].as_str().unwrap_or(""),proposed["bankAccountNumber"].as_str().unwrap_or(""),proposed["clearedDate"].as_str().unwrap_or("")]).map_err(|e|e.to_string())?;
 if previous!=Some(status.as_str()){tx.execute("INSERT INTO cheque_status_history(cheque_number,status,changed_at) VALUES(?1,?2,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",rusqlite::params![number,status]).map_err(|e|e.to_string())?;}audit(&tx,"CHEQUE_SAVE",&number)?;let result=Cheque{number,received_date:proposed["receivedDate"].as_str().unwrap_or("").into(),date:proposed["date"].as_str().unwrap_or("").into(),party:proposed["party"].as_str().unwrap_or("").into(),amount:proposed["amount"].as_f64().unwrap_or(0.0),status:status.into(),check_number:proposed["checkNumber"].as_str().unwrap_or("").into(),direction:proposed["direction"].as_str().unwrap_or("").into(),bank_account_code:proposed["bankAccountCode"].as_str().unwrap_or("").into(),bank_name,bank_branch,bank_account_number:proposed["bankAccountNumber"].as_str().unwrap_or("").into(),cleared_date:proposed["clearedDate"].as_str().unwrap_or("").into()};tx.commit().map_err(|e|e.to_string())?;Ok(result)
}

#[tauri::command(rename="cheques:remove")]
fn cheques_remove(number:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{cheques_remove_impl(number, &db)}
fn cheques_remove_impl(number:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM cheques WHERE number=?1)",[&number],|r|r.get(0)).map_err(|e|e.to_string())?;if !exists{return Err("Cheque does not exist".into())}let linked:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM vouchers WHERE cheque_number=?1 UNION ALL SELECT 1 FROM voucher_lines WHERE cheque_number=?1)",[&number],|r|r.get(0)).map_err(|e|e.to_string())?;if linked{return Err("This cheque is linked to a saved voucher and cannot be deleted".into())}tx.execute("DELETE FROM cheque_status_history WHERE cheque_number=?1",[&number]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM cheques WHERE number=?1",[&number]).map_err(|e|e.to_string())?;audit(&tx,"CHEQUE_DELETE",&number)?;tx.commit().map_err(|e|e.to_string())}

#[tauri::command(rename="vouchers:save")]
fn vouchers_save(value:serde_json::Value,db:tauri::State<'_,OfficeDb>)->Result<Voucher,String>{vouchers_save_impl(value, &db)}
fn normalize_voucher_lines(value: Option<&serde_json::Value>) -> serde_json::Value {
  serde_json::Value::Array(value.and_then(|lines| lines.as_array()).into_iter().flatten().filter(|line| line.get("systemGenerated").and_then(|v|v.as_bool())!=Some(true)).map(|line| {
    serde_json::json!({
      "accountCode": line.get("accountCode").and_then(|v| v.as_str()).unwrap_or(""),
      "debit": line.get("debit").and_then(|v| v.as_f64()).unwrap_or(0.0),
      "credit": line.get("credit").and_then(|v| v.as_f64()).unwrap_or(0.0),
      "paymentMethod": line.get("paymentMethod").and_then(|v| v.as_str()).unwrap_or(""),
      "chequeNumber": line.get("chequeNumber").and_then(|v| v.as_str()).unwrap_or(""),
      "narration": line.get("narration").and_then(|v| v.as_str()).unwrap_or(""),
      "systemGenerated": false,
    })
  }).collect())
}
fn voucher_suspense_account(tx:&rusqlite::Transaction<'_>)->Result<String,String>{
 let existing:Option<String>=tx.query_row("SELECT code FROM accounts WHERE system_managed=1 AND lower(description)='voucher suspense' ORDER BY code LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
 if let Some(code)=existing{return Ok(code)}
 let parent:Option<String>=tx.query_row("SELECT code FROM accounts WHERE parent_code IS NULL AND lower(description)='liabilities' ORDER BY code LIMIT 1",[],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
 let code=account_code_next(tx,parent.as_deref().unwrap_or(""))?;
 tx.execute("INSERT INTO accounts(code,description,parent_code,opening_balance,opening_balance_side,account_type,system_managed) VALUES(?1,'Voucher Suspense',?2,0,'DEBIT','UNCLASSIFIED',1)",rusqlite::params![code,parent]).map_err(|e|e.to_string())?;
 audit(tx,"VOUCHER_SUSPENSE_ACCOUNT_AUTO_CREATE",&code)?;
 Ok(code)
}
fn vouchers_save_impl(value:serde_json::Value,db:&OfficeDb)->Result<Voucher,String>{
 let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let number=required(&json_string(&value,"number",""),"Voucher number")?;let mut kind=json_string(&value,"type","VOUCHER").trim().to_uppercase();if kind.is_empty(){kind="VOUCHER".into()}let date=required(&json_string(&value,"date",""),"Voucher date")?;valid_date(&date).map_err(|_|"Voucher date must be a real date in yyyy-MM-dd format".to_owned())?;if !["VOUCHER","JOURNAL VOUCHER","PAYMENT","RECEIPT"].contains(&kind.as_str()){return Err("Voucher type is not supported".into())}
 let lines=value.get("lines").and_then(|v|v.as_array()).ok_or("A voucher needs at least one line")?;if lines.is_empty(){return Err("A voucher needs at least one line".into())}let mut normalized=Vec::new();let(mut debit_total,mut credit_total)=(0.0,0.0);
 for (i,line) in lines.iter().enumerate(){let account=required(line.get("accountCode").and_then(|v|v.as_str()).unwrap_or(""),"Account")?;if !tx.query_row("SELECT EXISTS(SELECT 1 FROM accounts WHERE code=?1)",[&account],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err(format!("Unknown account: {account}"))}let debit=nonnegative(line.get("debit").and_then(|v|v.as_f64()).unwrap_or(0.0),"Debit")?;let credit=nonnegative(line.get("credit").and_then(|v|v.as_f64()).unwrap_or(0.0),"Credit")?;if debit>0.0&&credit>0.0{return Err("A voucher line cannot have both debit and credit".into())}if debit==0.0&&credit==0.0{return Err("Each voucher line needs a debit or credit amount".into())}let method=if ["JOURNAL VOUCHER","PAYMENT","RECEIPT"].contains(&kind.as_str()){line.get("paymentMethod").and_then(|v|v.as_str()).unwrap_or("").trim().to_uppercase()}else{String::new()};if !method.is_empty()&&! ["CASH","CHEQUE"].contains(&method.as_str()){return Err("Cash / Cheque value is not supported".into())}let cheque=if method=="CHEQUE"{required(line.get("chequeNumber").and_then(|v|v.as_str()).unwrap_or(""),"Cheque ID")?}else{String::new()};if !cheque.is_empty()&&!tx.query_row("SELECT EXISTS(SELECT 1 FROM cheques WHERE number=?1)",[&cheque],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err(format!("Selected cheque ID does not exist: {cheque}"))}debit_total+=debit;credit_total+=credit;normalized.push(VoucherLine{line_number:i as i64+1,account_code:account,debit,credit,payment_method:method,cheque_number:cheque,narration:line.get("narration").and_then(|v|v.as_str()).unwrap_or("").trim().to_owned(),system_generated:line.get("systemGenerated").and_then(|v|v.as_bool()).unwrap_or(false)});}
 if kind=="VOUCHER" && (debit_total-credit_total).abs()>1e-8{return Err("Debit and credit totals must balance".into())}let cheque=if ["PAYMENT","RECEIPT"].contains(&kind.as_str())&& !json_string(&value,"chequeNumber","").is_empty(){required(&json_string(&value,"chequeNumber",""),"Cheque ID")?}else{String::new()};if !cheque.is_empty()&&!tx.query_row("SELECT EXISTS(SELECT 1 FROM cheques WHERE number=?1)",[&cheque],|r|r.get::<_,bool>(0)).map_err(|e|e.to_string())?{return Err("Selected cheque ID does not exist".into())}
 let existing:Option<(String,String,String,String,String,String,String,i64,String)>=tx.query_row("SELECT number,date,COALESCE(narration,''),COALESCE(reference,''),voucher_type,payment_method,cheque_number,COALESCE(is_auto,0),COALESCE(source_challan,'') FROM vouchers WHERE number=?1",[&number],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?,r.get(8)?))).optional().map_err(|e|e.to_string())?;
 let update=value.get("update").and_then(|v|v.as_bool()).unwrap_or(false);if existing.is_some()&&!update{return Err(format!("Voucher number already exists: {number}"))}if existing.is_none()&&update{return Err("Voucher does not exist".into())}if let Some(old)=&existing{if old.4!=kind{return Err("An existing voucher cannot be changed to another voucher type".into())}if old.7!=0{return Err(format!("Voucher {number} is generated automatically from challan {}. Edit the challan instead.",if old.8.is_empty(){"(linked)"}else{old.8.as_str()}))}}
 let narration=json_string(&value,"narration","").trim().to_owned();let reference=json_string(&value,"reference","").trim().to_owned();let proposed=serde_json::json!({"date":date,"narration":narration,"reference":reference,"paymentMethod":"","chequeNumber":cheque,"lines":normalized.iter().map(|l|serde_json::json!({"accountCode":l.account_code,"debit":l.debit,"credit":l.credit,"paymentMethod":l.payment_method,"chequeNumber":l.cheque_number,"narration":l.narration,"systemGenerated":l.system_generated})).collect::<Vec<_>>()});
 let merged=if let Some(old)=&existing{if let Some(base)=value.get("__baseline"){let mut curr_lines=Vec::new();let mut q=tx.prepare("SELECT account_code,debit,credit,payment_method,cheque_number,narration FROM voucher_lines WHERE voucher_number=?1 AND system_generated=0 ORDER BY line_number").map_err(|e|e.to_string())?;let rows=q.query_map([&number],|r|Ok(serde_json::json!({"accountCode":r.get::<_,String>(0)?,"debit":r.get::<_,f64>(1)?,"credit":r.get::<_,f64>(2)?,"paymentMethod":r.get::<_,String>(3)?,"chequeNumber":r.get::<_,String>(4)?,"narration":r.get::<_,String>(5)?,"systemGenerated":false}))).map_err(|e|e.to_string())?;for r in rows{curr_lines.push(r.map_err(|e|e.to_string())?)}drop(q);let current=serde_json::json!({"date":old.1,"narration":old.2,"reference":old.3,"paymentMethod":old.5,"chequeNumber":old.6,"lines":curr_lines});let mut normalized_base=base.clone();normalized_base["lines"]=normalize_voucher_lines(base.get("lines"));merge_fields(Some(current),Some(&normalized_base),proposed,&[("date",false),("narration",false),("reference",false),("paymentMethod",false),("chequeNumber",false),("lines",false)],"voucher")?}else{proposed}}else{proposed};
 let final_lines=merged["lines"].as_array().ok_or("A voucher needs at least one line")?;let mut stored_lines=final_lines.clone();if kind=="JOURNAL VOUCHER"{let debit_total:f64=stored_lines.iter().map(|line|line["debit"].as_f64().unwrap_or(0.0)).sum();let credit_total:f64=stored_lines.iter().map(|line|line["credit"].as_f64().unwrap_or(0.0)).sum();let difference=debit_total-credit_total;if difference.abs()>1e-8{let account=voucher_suspense_account(&tx)?;stored_lines.push(serde_json::json!({"accountCode":account,"debit":if difference<0.0{-difference}else{0.0},"credit":if difference>0.0{difference}else{0.0},"paymentMethod":"","chequeNumber":"","narration":"Automatic balancing adjustment","systemGenerated":true}));}}tx.execute("INSERT INTO vouchers(number,date,narration,reference,voucher_type,payment_method,cheque_number,is_auto,source_challan) VALUES(?1,?2,?3,?4,?5,'',?6,0,'') ON CONFLICT(number) DO UPDATE SET date=excluded.date,narration=excluded.narration,reference=excluded.reference,voucher_type=excluded.voucher_type,payment_method='',cheque_number=excluded.cheque_number,is_auto=0,source_challan=''",rusqlite::params![number,merged["date"].as_str().unwrap_or(&date),merged["narration"].as_str().unwrap_or(&narration),merged["reference"].as_str().unwrap_or(&reference),kind,merged["chequeNumber"].as_str().unwrap_or(&cheque)]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM voucher_lines WHERE voucher_number=?1",[&number]).map_err(|e|e.to_string())?;let mut result_lines=Vec::new();for (i,line) in stored_lines.iter().enumerate(){let account=line["accountCode"].as_str().unwrap_or("");let d=line["debit"].as_f64().unwrap_or(0.0);let cr=line["credit"].as_f64().unwrap_or(0.0);let method=line["paymentMethod"].as_str().unwrap_or("");let chq=line["chequeNumber"].as_str().unwrap_or("");let narration=line["narration"].as_str().unwrap_or("");let system_generated=line["systemGenerated"].as_bool().unwrap_or(false);tx.execute("INSERT INTO voucher_lines(voucher_number,line_number,account_code,debit,credit,payment_method,cheque_number,narration,system_generated) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",rusqlite::params![number,i as i64+1,account,d,cr,method,chq,narration,system_generated]).map_err(|e|e.to_string())?;result_lines.push(VoucherLine{line_number:i as i64+1,account_code:account.into(),debit:d,credit:cr,payment_method:method.into(),cheque_number:chq.into(),narration:narration.into(),system_generated})}let allocations:Vec<AllocationInput>=Vec::new();let action=if existing.is_some(){"VOUCHER_UPDATE".to_owned()}else{format!("{}_POST",kind.replace(" ","_"))};audit(&tx,&action,&number)?;let result=Voucher{number,date:merged["date"].as_str().unwrap_or(&date).into(),narration:Some(merged["narration"].as_str().unwrap_or(&narration).into()),reference:Some(merged["reference"].as_str().unwrap_or(&reference).into()),kind,payment_method:String::new(),cheque_number:merged["chequeNumber"].as_str().unwrap_or(&cheque).into(),is_auto:false,source_challan:String::new(),allocations:allocations.clone(),lines:result_lines};tx.commit().map_err(|e|e.to_string())?;Ok(result)
}

#[tauri::command(rename="vouchers:remove")]
fn vouchers_remove(number:String,db:tauri::State<'_,OfficeDb>)->Result<(),String>{vouchers_remove_impl(number, &db)}
fn vouchers_remove_impl(number:String,db:&OfficeDb)->Result<(),String>{let mut c=db.0.lock().map_err(|e|e.to_string())?;let tx=c.transaction().map_err(|e|e.to_string())?;let existing:Option<(String,i64,String)>=tx.query_row("SELECT voucher_type,COALESCE(is_auto,0),COALESCE(source_challan,'') FROM vouchers WHERE number=?1",[&number],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;let (kind,is_auto,source)=existing.ok_or("Voucher does not exist")?;if is_auto!=0{return Err(format!("Voucher {number} is generated automatically from challan {}. Delete or edit that challan instead.",if source.is_empty(){"(linked)"}else{source.as_str()}))}tx.execute("DELETE FROM voucher_lines WHERE voucher_number=?1",[&number]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM vouchers WHERE number=?1",[&number]).map_err(|e|e.to_string())?;audit(&tx,"VOUCHER_DELETE",&format!("{number} · {kind}"))?;tx.commit().map_err(|e|e.to_string())}

#[cfg(test)]
mod accounting_tests {
  use super::*;
  #[test]
  fn auth_status_reports_only_active_admin_tools_unlocks() {
    let mut auth = AuthData::default();
    auth.admin_unlocks.insert("admin".into(), 200);
    assert_eq!(active_admin_unlock_expiry(&auth, "admin", 199), Some(200));
    assert_eq!(active_admin_unlock_expiry(&auth, "admin", 200), None);
    assert_eq!(active_admin_unlock_expiry(&auth, "other", 199), None);
  }
  #[test]
  fn sse_event_sequence_reads_revision_from_ready_and_changed_events() {
    assert_eq!(sse_event_sequence("event: ready\ndata: {\"sequence\":42}"), Some(42));
    assert_eq!(sse_event_sequence("event: changed\ndata: {\"sequence\":7}"), Some(7));
    assert_eq!(sse_event_sequence(": keep-alive"), None);
    assert_eq!(sse_event_sequence("event: ready\ndata: invalid"), None);
  }
  #[test]
  fn bearer_token_extracts_only_the_token() {
    assert_eq!(bearer_token("GET /events HTTP/1.1\r\nauthorization: Bearer abc123\r\nhost: x").as_deref(), Some("abc123"));
    assert_eq!(bearer_token("Authorization:Bearer  def456 ").as_deref(), Some("def456"));
    assert_eq!(bearer_token("authorization: Basic abc123"), None);
    assert_eq!(bearer_token("authorization: Bearer "), None);
    assert_eq!(bearer_token("host: example"), None);
  }
  #[test]
  fn remote_status_null_session_retains_session_instead_of_clearing_token() {
    let null_session = serde_json::json!({"session":null});
    let active_session = serde_json::json!({"session":{"username":"admin"}});
    assert!(!remote_response_clears_token("auth:status", None, Some("new-token"), &null_session));
    assert!(!remote_response_clears_token("auth:status", Some("old-token"), Some("new-token"), &null_session));
    assert!(!remote_response_clears_token("auth:status", Some("same-token"), Some("same-token"), &null_session));
    assert!(!remote_response_clears_token("auth:status", Some("same-token"), Some("same-token"), &active_session));
    assert!(remote_response_clears_token("auth:logout", Some("same-token"), Some("same-token"), &null_session));
  }
  #[test]
  fn database_tools_is_a_grantable_permission() {
    let permissions = encode_permissions(&["Overview".into(), "Database Tools".into(), "Company Profile".into()]);
    assert!(permissions.iter().any(|permission| permission == "Database Tools"));
    assert!(!permissions.iter().any(|permission| permission == "Company Profile"));
    let db = test_db();
    let backup = rpc_permission("database:backup", &[], &db.0).expect("backup RPC");
    let directory = rpc_permission("database:backup-directory", &[], &db.0).expect("backup directory RPC");
    let verify = rpc_permission("database:verify", &[], &db.0).expect("verify RPC");
    assert_eq!(backup, vec!["Database Tools"]);
    assert_eq!(directory, vec!["Database Tools"]);
    assert_eq!(verify, vec!["Database Tools"]);
    assert!(!rpc_admin_only("database:backup"));
    assert!(!rpc_admin_unlock_required("database:verify"));
    assert!(rpc_admin_only("server:start"));
    assert!(rpc_admin_unlock_required("server:start"));
  }
  #[test]
  fn permission_preset_save_and_remove_return_updated_lists() {
    let db = test_db();
    let saved = presets_save_impl(
      serde_json::json!({"name":"Operators","description":"","permissions":["Items"]}),
      &db,
      "admin",
    ).expect("save permission preset");
    assert_eq!(saved.len(), 1);
    let removed = presets_remove_impl(
      "Operators",
      &db,
      "admin",
      "PERMISSION_PRESET_DELETE",
    ).expect("remove permission preset");
    assert!(removed.is_empty());
  }
  #[test]
  fn permission_preset_create_and_rename_never_overwrite_another_preset() {
    let db = test_db();
    for (name, description) in [("Operators", "First"), ("Managers", "Second")] {
      presets_save_impl(
        serde_json::json!({"name":name,"description":description,"permissions":["Items"]}),
        &db,
        "admin",
      ).expect("save initial preset");
    }
    let create_error = match presets_save_impl(
      serde_json::json!({"name":"Managers","description":"Overwrite","permissions":["Reports"]}),
      &db,
      "admin",
    ) {
      Err(error) => error,
      Ok(_) => panic!("duplicate preset name must be rejected"),
    };
    assert_eq!(create_error, "A permission preset with that name already exists");
    let rename_error = match presets_save_impl(
      serde_json::json!({"name":"Managers","originalName":"Operators","description":"Overwrite","permissions":["Reports"]}),
      &db,
      "admin",
    ) {
      Err(error) => error,
      Ok(_) => panic!("rename to another preset must be rejected"),
    };
    assert_eq!(rename_error, "A permission preset with that name already exists");
    let saved = presets_list_impl(&db).expect("list original presets");
    assert_eq!(saved.len(), 2);
    assert_eq!(
      saved.iter().find(|preset| preset.name == "Operators").unwrap().description,
      "First",
    );
    assert_eq!(
      saved.iter().find(|preset| preset.name == "Managers").unwrap().description,
      "Second",
    );
  }
  #[test]
  fn rust_csv_export_quotes_and_protects_formula_cells() {
    let columns=vec!["Name".to_owned(),"Amount".to_owned()];
    let rows=vec![serde_json::json!({"Name":" =1+1","Amount":12})];
    let csv=report_csv("Report","Records: 1",&columns,&rows);
    assert!(csv.starts_with('\u{feff}'));
    assert!(csv.contains("\"Report\"\r\n\"Records: 1\"\r\n\r\n\"Name\",\"Amount\"\r\n\"' =1+1\",\"12\""));
  }
  #[test]
  fn report_safe_name_uses_fallback_for_empty_names() {
    assert_eq!(report_safe_name("", "xlsx"), "report.xlsx");
    assert_eq!(report_safe_name("  ", "xlsx"), "report.xlsx");
  }
  #[test]
  fn rust_xlsx_export_has_store_only_zip_headers() {
    let bytes=report_xlsx("Report","Records: 1",&["Name".into()],&[serde_json::json!({"Name":"Example"})]);
    assert_eq!(&bytes[..4],&0x04034b50u32.to_le_bytes());
    assert!(bytes.windows(4).any(|v|v==0x06054b50u32.to_le_bytes()));
  }
  #[test]
  fn report_commands_return_explicit_ordered_column_metadata() {
    let db=test_db();
    let criteria=ReportCriteria{from:String::new(),to:String::new(),filter:String::new(),party:String::new(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    let result=reports_run_impl("Party Wise Item Detail",criteria,&db).expect("party item report");
    assert_eq!(result["columns"][0],"Party");
    assert_eq!(result["columns"][10],"Amount");
  }
  #[test]
  fn party_ledger_omits_uncleared_cheque_column() {
    let db=test_db();
    {
      let conn=db.0.lock().expect("test database");
      conn.execute("UPDATE accounts SET description='Party' WHERE code='201'",[]).expect("mark party account");
      conn.execute("INSERT INTO cheques(number,cheque_date,party,amount,status,manual_id,direction) VALUES('CHQ-1','2026-12-29','201',1250,'PENDING','CHK-1','PAYMENT')",[]).expect("insert pending cheque");
    }
    let criteria=ReportCriteria{from:String::new(),to:String::new(),filter:String::new(),party:"201".into(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    let result=reports_run_impl("Party Ledger",criteria,&db).expect("party ledger report");
    assert_eq!(result["columns"].as_array().and_then(|columns|columns.last()).and_then(|value|value.as_str()),Some("Balance"));
    assert!(result["columns"].as_array().is_some_and(|columns|columns.iter().all(|column|column.as_str()!=Some("Uncleared cheques"))));
  }
  #[test]
  fn party_ledger_returns_entries_for_any_account() {
    let db=test_db();
    {
      let conn=db.0.lock().expect("test database");
      conn.execute("INSERT INTO vouchers(number,date,voucher_type) VALUES('V-CASH','2026-12-02','PAYMENT')",[]).expect("insert voucher");
      conn.execute("INSERT INTO voucher_lines(voucher_number,line_number,account_code,debit,credit) VALUES('V-CASH',1,'101',150,0),('V-CASH',2,'201',0,150)",[]).expect("insert voucher lines");
    }
    let criteria=ReportCriteria{from:String::new(),to:String::new(),filter:String::new(),party:"101".into(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    let result=reports_run_impl("Party Ledger",criteria,&db).expect("party ledger report");
    let rows=result["rows"].as_array().expect("rows array");
    assert!(rows.iter().any(|row|row["Document No."]=="V-CASH"&&row["Debit"]==150.0&&row["__partyCode"]=="101"));
  }
  #[test]
  fn yearly_report_returns_backend_calculated_months_and_footer() {
    let db=test_db();
    {
      let conn=db.0.lock().expect("test database");
      conn.execute("UPDATE accounts SET opening_balance=1000,opening_balance_side='DEBIT' WHERE code='201'",[]).expect("customer opening");
      conn.execute("UPDATE accounts SET opening_balance=400,opening_balance_side='CREDIT' WHERE code='202'",[]).expect("supplier opening");
      conn.execute("INSERT INTO items(code,description,unit,purchase_rate) VALUES('ITM-X','Test item','Unit',50)",[]).expect("item");
      conn.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount,brand) VALUES('2026-01-02','OPENING','OPENING','ITM-X','Main',10,50,500,'Brand A')",[]).expect("opening stock");
      conn.execute("INSERT INTO challans(number,type,date,party,location,total) VALUES('PUR-1','PURCHASE','2026-01-05','202','Main',500)",[]).expect("purchase challan");
      conn.execute("INSERT INTO challans(number,type,date,party,location,total) VALUES('SAL-1','SALE','2026-02-10','201','Main',600)",[]).expect("sale challan");
      conn.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount,brand) VALUES('2026-02-10','SAL-1','SALE','ITM-X','Main',-4,150,-600,'Brand A')",[]).expect("sale stock");
      conn.execute("INSERT INTO vouchers(number,date,voucher_type) VALUES('V-1','2026-11-05','PAYMENT')",[]).expect("november voucher");
      conn.execute("INSERT INTO voucher_lines(voucher_number,line_number,account_code,debit,credit) VALUES('V-1',1,'202',200,0),('V-1',2,'101',0,200)",[]).expect("november voucher lines");
      conn.execute("INSERT INTO vouchers(number,date,voucher_type) VALUES('V-2','2026-12-05','RECEIPT')",[]).expect("december voucher");
      conn.execute("INSERT INTO voucher_lines(voucher_number,line_number,account_code,debit,credit) VALUES('V-2',1,'101',100,0),('V-2',2,'201',0,100)",[]).expect("december voucher lines");
    }
    let criteria=|| ReportCriteria{from:"2026-12-01".into(),to:"2026-12-31".into(),filter:String::new(),party:String::new(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    let result=reports_run_impl("Yearly Report",criteria(),&db).expect("yearly report");
    let rows=result["rows"].as_array().expect("rows array");
    assert_eq!(rows.len(),12);
    assert_eq!(result["columns"],serde_json::json!(["Month","Total","Monthly"]));
    let number=|value:&serde_json::Value| value.as_f64().expect("numeric value");
    let month=|index:usize| &rows[index];
    assert_eq!(month(0)["Month"],"Jan-26");
    assert!((number(&month(0)["Total"])-600.0).abs()<1e-6);
    assert!((number(&month(0)["Monthly"])-600.0).abs()<1e-6);
    assert!((number(&month(1)["Total"])-1000.0).abs()<1e-6);
    assert!((number(&month(1)["Monthly"])-400.0).abs()<1e-6);
    for index in 2..10 {
      assert!(month(index)["Total"].is_null(),"month {} total should be blank",index+1);
      assert!(month(index)["Monthly"].is_null(),"month {} monthly should be blank",index+1);
      assert_eq!(month(index)["__hasData"],0);
    }
    assert!((number(&month(10)["Total"])-1200.0).abs()<1e-6);
    assert!((number(&month(10)["Monthly"])-1200.0).abs()<1e-6);
    assert!((number(&month(11)["Total"])-1100.0).abs()<1e-6);
    assert!((number(&month(11)["Monthly"])+100.0).abs()<1e-6);
    assert!((number(&month(11)["__receivable"])-1500.0).abs()<1e-6);
    assert!((number(&month(11)["__stock"])-300.0).abs()<1e-6);
    assert!((number(&month(11)["__total"])-1800.0).abs()<1e-6);
    assert!((number(&month(11)["__payable"])-700.0).abs()<1e-6);
    assert!((number(&month(11)["__netPf"])-1100.0).abs()<1e-6);
    assert!((number(&month(11)["__monthlyTotal"])-2100.0).abs()<1e-6);
    let invalid=reports_run_impl("Yearly Report",ReportCriteria{from:"2026-13-01".into(),..criteria()},&db);
    assert!(invalid.is_err());
  }
  #[test]
  fn stock_ledger_pending_goods_rows_show_party_name() {
    let db=test_db();
    {
      let conn=db.0.lock().expect("test database");
      conn.execute("INSERT INTO items(code,description,unit,purchase_rate) VALUES('ITM-P','Pending item','Unit',10)",[]).expect("insert pending item");
      conn.execute("INSERT INTO pending_goods(id,party_name,brand,category,item_code,quantity,created_at) VALUES(1,'Party Alpha','Brand A','Cat A','ITM-P',2,'2026-01-01')",[]).expect("insert pending goods");
      conn.execute("INSERT INTO stock_movements(date,document,type,item_code,location,quantity,rate,amount,brand,category) VALUES('2026-01-03','PENDING-1','PENDING GOODS','ITM-P','Main',-2,0,0,'Brand A','Cat A')",[]).expect("insert pending movement");
    }
    let criteria=ReportCriteria{from:String::new(),to:String::new(),filter:String::new(),party:String::new(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    let result=reports_run_impl("Stock Ledger",criteria,&db).expect("stock ledger report");
    let pending=result["rows"].as_array().and_then(|rows|rows.iter().find(|row|row["Document No."]=="PENDING-1")).expect("pending goods ledger row");
    assert_eq!(pending["Party"],"Party Alpha");
  }
  #[test]
  fn all_sidebar_report_names_have_a_rust_sql_route() {
    let db=test_db();
    let criteria=ReportCriteria{from:String::new(),to:String::new(),filter:String::new(),party:String::new(),account:String::new(),item:String::new(),location:String::new(),brand:String::new(),category:String::new()};
    for name in ["Party Ledger","Stock Ledger","Stock Ledger Item Wise","Yearly Report","Party Wise Item Detail","Sales Profitability Report","Stock Valuation Summary","Aging Report","Account Activity Summary"] {
      let result=reports_run_impl(name,ReportCriteria{from:criteria.from.clone(),to:criteria.to.clone(),filter:criteria.filter.clone(),party:criteria.party.clone(),account:criteria.account.clone(),item:criteria.item.clone(),location:criteria.location.clone(),brand:criteria.brand.clone(),category:criteria.category.clone()},&db).unwrap_or_else(|error|panic!("{name}: {error}"));
      assert!(result["columns"].is_array(),"{name} should provide ordered columns");
    }
  }
  #[test]
  fn rpc_reports_permissions_and_device_binding_are_enforced() {
    let db=test_db();
    let required=rpc_permission("reports:run",&[],&db.0).expect("supported report RPC");
    assert!(required.contains(&"Reports"));
    assert!(rpc_permission("database:restore",&[],&db.0).is_none());
    {let conn=db.0.lock().expect("test database");conn.execute("INSERT INTO authorized_devices(device_id,username,name,certificate_fingerprint,created_at) VALUES('dev-1','admin','Client','aabbcc','now')",[]).expect("enroll device");}
    {let conn=db.0.lock().expect("test database");let stored:String=conn.query_row("SELECT certificate_fingerprint FROM authorized_devices WHERE device_id='dev-1'",[],|r|r.get(0)).expect("read enrolled fingerprint");assert_eq!(stored,"aabbcc");let value:i64=conn.query_row("SELECT EXISTS(SELECT 1 FROM authorized_devices WHERE device_id='dev-1' AND lower(replace(certificate_fingerprint,':',''))='aabbcc' AND COALESCE(revoked_at,'')='')",[],|r|r.get(0)).expect("check enrolled device");assert_eq!(value,1);}
    assert!(rpc_device_registered(&db.0,"dev-1","aabbcc"));
    assert!(!rpc_device_registered(&db.0,"dev-1","ddeeff"));
    {let conn=db.0.lock().expect("test database");conn.execute("UPDATE authorized_devices SET revoked_at='revoked' WHERE device_id='dev-1'",[]).expect("revoke device");}
    assert!(!rpc_device_registered(&db.0,"dev-1","aabbcc"));
  }
  #[test]
  fn rpc_session_refresh_and_change_events_follow_host_state() {
    let db=test_db();
    {let conn=db.0.lock().expect("test database");conn.execute("INSERT INTO users(username,password_hash,permissions,is_admin) VALUES('admin','',?1,1)",[encode_permissions(&["Reports".into()]).join("\u{1f}")]).expect("create user");}
    let session=OfficeSession{username:"admin".into(),permissions:vec!["Reports".into()],is_administrator:true};
    assert_eq!(rpc_refresh_session(&db.0,session.clone()).expect("live session").permissions,vec!["Reports"]);
    let (sender,receiver)=std::sync::mpsc::channel();let bus=OfficeRpcEventState::default();bus.0.listeners.lock().expect("listeners").insert(1,sender);rpc_broadcast(&bus);receiver.recv_timeout(Duration::from_millis(100)).expect("change notification");
    {let conn=db.0.lock().expect("test database");conn.execute("DELETE FROM users WHERE username='admin'",[]).expect("remove user");}
    assert!(rpc_refresh_session(&db.0,session).is_none());
  }
  #[test]
  fn host_client_tls_loopback_requires_and_accepts_enrolled_client_certificate() {
    fn issue_cert(ca:&X509,ca_key:&PKey<Private>,common_name:&str,ca_cert:bool)->(PKey<Private>,X509){
      let key=PKey::from_rsa(Rsa::generate(2048).expect("RSA key")).expect("private key");
      let mut name=X509NameBuilder::new().expect("name builder");name.append_entry_by_text("CN",common_name).expect("common name");let name=name.build();
      let mut serial=openssl::bn::BigNum::new().expect("serial");serial.rand(64,openssl::bn::MsbOption::MAYBE_ZERO,false).expect("random serial");let serial=serial.to_asn1_integer().expect("ASN.1 serial");
      let mut builder=X509::builder().expect("certificate builder");builder.set_version(2).expect("version");builder.set_serial_number(&serial).expect("serial");builder.set_subject_name(&name).expect("subject");builder.set_issuer_name(ca.subject_name()).expect("issuer");builder.set_pubkey(&key).expect("public key");builder.set_not_before(&Asn1Time::days_from_now(0).expect("not before")).expect("not before");builder.set_not_after(&Asn1Time::days_from_now(1).expect("not after")).expect("not after");
      let mut constraints=BasicConstraints::new();if ca_cert{constraints.critical().ca();}builder.append_extension(constraints.build().expect("constraints")).expect("append constraints");let mut usage=KeyUsage::new();usage.digital_signature().key_encipherment();if ca_cert{usage.key_cert_sign().crl_sign();}builder.append_extension(usage.build().expect("usage")).expect("append usage");builder.sign(ca_key,MessageDigest::sha256()).expect("sign certificate");(key,builder.build())
    }
    let ca_key=PKey::from_rsa(Rsa::generate(2048).expect("CA RSA key")).expect("CA key");let mut ca_name=X509NameBuilder::new().expect("CA name");ca_name.append_entry_by_text("CN","TradeLedger Loopback Test CA").expect("CA CN");let ca_name=ca_name.build();let mut ca_builder=X509::builder().expect("CA builder");ca_builder.set_version(2).expect("CA version");let mut serial=openssl::bn::BigNum::new().expect("CA serial");serial.rand(64,openssl::bn::MsbOption::MAYBE_ZERO,false).expect("CA serial random");ca_builder.set_serial_number(&serial.to_asn1_integer().expect("CA serial ASN.1")).expect("CA serial set");ca_builder.set_subject_name(&ca_name).expect("CA subject");ca_builder.set_issuer_name(&ca_name).expect("CA issuer");ca_builder.set_pubkey(&ca_key).expect("CA public key");ca_builder.set_not_before(&Asn1Time::days_from_now(0).expect("CA not before")).expect("CA start");ca_builder.set_not_after(&Asn1Time::days_from_now(1).expect("CA not after")).expect("CA end");let mut ca_constraints=BasicConstraints::new();ca_constraints.critical().ca();ca_builder.append_extension(ca_constraints.build().expect("CA constraints")).expect("CA constraints append");ca_builder.sign(&ca_key,MessageDigest::sha256()).expect("CA sign");let ca=ca_builder.build();
    let (server_key,server_cert)=issue_cert(&ca,&ca_key,"localhost",false);let (client_key,client_cert)=issue_cert(&ca,&ca_key,"device-loopback",false);
    let mut acceptor=SslAcceptor::mozilla_intermediate(SslMethod::tls()).expect("TLS acceptor");acceptor.set_private_key(&server_key).expect("server key");acceptor.set_certificate(&server_cert).expect("server cert");acceptor.cert_store_mut().add_cert(ca.clone()).expect("trusted CA");acceptor.set_verify(SslVerifyMode::PEER|SslVerifyMode::FAIL_IF_NO_PEER_CERT);let acceptor=acceptor.build();
    let listener=TcpListener::bind("127.0.0.1:0").expect("loopback listener");let address=listener.local_addr().expect("loopback address");let host=thread::spawn(move||{let (stream,_)=listener.accept().expect("client accepted");let mut tls=acceptor.accept(stream).expect("client certificate accepted");let mut request=[0;4];tls.read_exact(&mut request).expect("client request");assert_eq!(&request,b"ping");tls.write_all(b"pong").expect("host response");});
    let mut connector=SslConnector::builder(SslMethod::tls()).expect("TLS connector");connector.cert_store_mut().add_cert(ca).expect("trusted CA");connector.set_certificate(&client_cert).expect("client cert");connector.set_private_key(&client_key).expect("client key");let connector=connector.build();let socket=TcpStream::connect(address).expect("connect host");let mut tls=connector.connect("localhost",socket).expect("mutual TLS handshake");tls.write_all(b"ping").expect("client request");let mut reply=[0;4];tls.read_exact(&mut reply).expect("host reply");assert_eq!(&reply,b"pong");host.join().expect("host thread");
  }

  fn test_db() -> OfficeDb {
    let connection = Connection::open_in_memory().expect("in-memory SQLite database");
    initialize_db(&connection).expect("initialize schema");
    connection.execute("INSERT INTO accounts(code,description,parent_code) VALUES('201','Customer',NULL),('202','Supplier',NULL),('101','Cash',NULL)", []).expect("insert test accounts");
    connection.execute("INSERT INTO locations(name) VALUES('Main')", []).expect("insert test location");
    OfficeDb(Arc::new(Mutex::new(connection)))
  }

  fn sale_challan(number: &str) -> serde_json::Value {
    serde_json::json!({
      "number": number, "type": "SALE", "date": "2026-12-01", "dueDate": "2026-12-31",
      "party": "201", "location": "Main", "description": "", "addOn": 0, "reduction": 0,
      "lines": [{"itemLabel": "Test item", "quantity": 1, "rate": 100, "amount": 100}]
    })
  }

  #[test]
  fn rpc_challans_list_dispatch_does_not_deadlock_database_lock() {
    let db=test_db();
    let session=OfficeSession{username:"admin".into(),permissions:vec!["Reports".into()],is_administrator:true};
    let (sender,receiver)=std::sync::mpsc::channel();
    let shared=db.0.clone();
    thread::spawn(move||{
      let result=rpc_list_dispatch("challans:list",&[],&session,&shared);
      let _=sender.send(result.is_ok());
    });
    let ok=receiver.recv_timeout(Duration::from_secs(2)).expect("challans:list RPC must not deadlock the database mutex");
    assert!(ok);
  }
  #[test]
  fn challan_save_does_not_create_a_voucher() {
    let db = test_db();
    let posted = challans_post_impl(serde_json::from_value(sale_challan("S-1")).unwrap(), &db).unwrap();
    assert_eq!(posted.total, 100.0);
    assert!(posted.voucher_number.is_empty());
    let connection = db.0.lock().unwrap();
    let count: i64 = connection.query_row("SELECT COUNT(*) FROM vouchers", [], |row| row.get(0)).unwrap();
    assert_eq!(count, 0);
  }

  #[test]
  fn payment_save_ignores_bill_allocations_and_preserves_existing_rows() {
    let db = test_db();
    challans_post_impl(serde_json::from_value(sale_challan("S-2")).unwrap(), &db).unwrap();
    {
      let connection = db.0.lock().unwrap();
      connection.execute("INSERT INTO payment_allocations(voucher_number,challan_number,allocated_amount) VALUES('legacy','S-2',12)", []).unwrap();
    }
    vouchers_save_impl(serde_json::json!({
      "number":"R-1", "date":"2026-12-02", "type":"RECEIPT",
      "lines":[{"accountCode":"101", "debit":40.0, "credit":0.0}, {"accountCode":"201", "debit":0.0, "credit":40.0}],
      "allocations":[{"challanNumber":"S-2", "allocatedAmount":40.0}]
    }), &db).unwrap();
    let connection = db.0.lock().unwrap();
    let (status, allocation_count): (String, i64) = connection.query_row(
      "SELECT payment_status,(SELECT COUNT(*) FROM payment_allocations WHERE challan_number='S-2') FROM challans WHERE number='S-2'",
      [], |row| Ok((row.get(0)?, row.get(1)?)),
    ).unwrap();
    assert_eq!(status, "UNPAID");
    assert_eq!(allocation_count, 1);
  }

  #[test]
  fn database_path_resolver_matches_startup_and_restore_paths() {
    let app_data_dir = Path::new("/office/app-data");
    assert_eq!(
      resolve_db_path(app_data_dir, None),
      app_data_dir.join("tauri-office.sqlite3")
    );
    assert_eq!(
      resolve_db_path(app_data_dir, Some(PathBuf::from("build/showcase-data.sqlite"))),
      PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("build/showcase-data.sqlite")
    );
  }

  #[test]
  fn database_snapshot_includes_committed_wal_data() {
    let directory = std::env::temp_dir().join(format!(
      "tradeledger-backup-test-{}",
      rand::random::<u64>()
    ));
    std::fs::create_dir_all(&directory).expect("create test directory");
    let source_path = directory.join("source.sqlite");
    let backup_path = directory.join("backup.sqlite");
    let writer = Connection::open(&source_path).expect("open source database");
    writer.pragma_update(None, "journal_mode", "WAL").expect("enable WAL");
    writer.execute_batch("CREATE TABLE backup_probe(value TEXT); INSERT INTO backup_probe VALUES('wal snapshot');").expect("write source row");
    let reader = Connection::open_with_flags(&source_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
      .expect("open read-only WAL source");
    backup_connection(&reader, &backup_path).expect("snapshot source database");
    reader.close().expect("close source reader");
    drop(writer);

    let backup = Connection::open(&backup_path).expect("open backup");
    let value: String = backup.query_row("SELECT value FROM backup_probe", [], |row| row.get(0))
      .expect("read backup row");
    assert_eq!(value, "wal snapshot");
    backup.close().expect("close backup");
    std::fs::remove_dir_all(directory).expect("remove test directory");
  }

}

fn database_backup_directory_impl(app: &tauri::AppHandle) -> Result<serde_json::Value, String> { let base=app.path().app_data_dir().map_err(|e|e.to_string())?; let config=base.join("backup-directory.json"); if let Ok(contents)=std::fs::read_to_string(config) { if let Ok(value)=serde_json::from_str::<serde_json::Value>(&contents) { if let Some(dir)=value.get("directory").and_then(|v|v.as_str()) { let p=Path::new(dir); if p.is_absolute(){return Ok(serde_json::json!({"directory":dir}));} } } } Ok(serde_json::json!({"directory":base.join("backups").to_string_lossy()})) }
#[tauri::command(rename = "database:backup-directory")]
fn database_backup_directory(app: tauri::AppHandle, state: tauri::State<'_, AuthState>) -> Result<serde_json::Value, String> { authorize_database_tools(&state)?; database_backup_directory_impl(&app) }

fn database_backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let value=database_backup_directory_impl(app)?;
  Ok(PathBuf::from(value["directory"].as_str().ok_or("Backup directory is invalid")?))
}
fn database_timestamp() -> String { now_ms().to_string() }
fn backup_connection(connection: &Connection, target: &Path) -> Result<(), String> {
  if let Some(parent)=target.parent(){std::fs::create_dir_all(parent).map_err(|e|e.to_string())?;}
  let mut destination=Connection::open(target).map_err(|e|e.to_string())?;
  rusqlite:: backup::Backup::new(connection,&mut destination).map_err(|e|e.to_string())?
    .run_to_completion(128,std::time::Duration::from_millis(10),None).map_err(|e|e.to_string())?;
  destination.close().map_err(|(_,e)|e.to_string())?;
  Ok(())
}
fn validate_restore_database(path: &Path) -> Result<(), String> {
  let candidate=Connection::open_with_flags(path,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e|e.to_string())?;
  let result=(|| {
    let integrity:Vec<String>=candidate.prepare("PRAGMA integrity_check").map_err(|e|e.to_string())?.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<_,_>>().map_err(|e|e.to_string())?;
    if integrity.as_slice()!=["ok"] {return Err("The selected database failed SQLite integrity verification".into())}
    let violations:i64=candidate.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check",[],|r|r.get(0)).map_err(|e|e.to_string())?;
    if violations>0{return Err("The selected database contains foreign-key violations".into())}
    for table in ["accounts","items","challans","challan_lines","vouchers","voucher_lines","stock_movements"] {
      let exists:bool=candidate.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",[table],|r|r.get(0)).map_err(|e|e.to_string())?;
      if !exists{return Err(format!("The selected database is missing required table: {table}"))}
    }
    Ok(())
  })();
  candidate.close().map_err(|(_,e)|e.to_string())?; result
}
#[tauri::command(rename="database:backup")]
fn database_backup(app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  let actor=authorize_database_tools(&state)?; let dir=database_backup_dir(&app)?;std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
  let name=format!("purchase-sale-{}.sqlite",database_timestamp());let path=dir.join(&name);let c=db.0.lock().map_err(|e|e.to_string())?;
  backup_connection(&c,&path)?;c.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'DATABASE_BACKUP',?2)",rusqlite::params![actor,name]).map_err(|e|e.to_string())?;
  let bytes=std::fs::metadata(&path).map_err(|e|e.to_string())?.len();Ok(serde_json::json!({"fileName":name,"bytes":bytes,"path":path.to_string_lossy()}))
}
#[tauri::command(rename="database:choose-backup-directory")]
async fn database_choose_backup_directory(app:tauri::AppHandle,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  authorize_admin(&state,true)?;let fallback=database_backup_dir(&app)?;
  let (sender,mut receiver)=tauri::async_runtime::channel(1);
  app.dialog().file().set_title("Choose backup folder").pick_folder(move |selected|{let _=sender.try_send(selected);});
  let Some(selected)=receiver.recv().await.flatten() else{return Ok(serde_json::json!({"canceled":true,"directory":fallback.to_string_lossy()}))};
  let directory=selected.into_path().map_err(|e|e.to_string())?;std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;
  let base=app.path().app_data_dir().map_err(|e|e.to_string())?;std::fs::create_dir_all(&base).map_err(|e|e.to_string())?;let target=base.join("backup-directory.json");let temporary=base.join("backup-directory.json.tmp");
  std::fs::write(&temporary,serde_json::to_vec(&serde_json::json!({"directory":directory})).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;std::fs::rename(temporary,target).map_err(|e|e.to_string())?;
  Ok(serde_json::json!({"canceled":false,"directory":directory.to_string_lossy()}))
}
#[tauri::command(rename="database:export")]
fn database_export(app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  let actor=authorize_admin(&state,true)?;let default=app.path().document_dir().map_err(|e|e.to_string())?.join(format!("purchase-sale-export-{}.json",now_ms()));
  let Some(selected)=app.dialog().file().set_title("Export office data").set_directory(default.parent().unwrap_or(Path::new("."))).set_file_name(default.file_name().unwrap_or_default().to_string_lossy()).add_filter("JSON data export",&["json"]).blocking_save_file() else{return Ok(serde_json::json!({"canceled":true}))};
  let path=selected.into_path().map_err(|e|e.to_string())?;let c=db.0.lock().map_err(|e|e.to_string())?;
  c.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'DATABASE_EXPORT','Business data JSON export')",[actor]).map_err(|e|e.to_string())?;
  let tables=["company_profile","accounts","items","item_brands","item_categories","locations","banks","cheques","cheque_status_history","challans","challan_lines","vouchers","voucher_lines","stock_movements","stock_transfers","audit_events"];
  let mut data=serde_json::Map::new();for table in tables {let mut statement=c.prepare(&format!("SELECT * FROM {table}")).map_err(|e|e.to_string())?;let names=statement.column_names().iter().map(|n|n.to_string()).collect::<Vec<_>>();let rows=statement.query_map([],|row|{let mut object=serde_json::Map::new();for (i,name) in names.iter().enumerate(){let value=match row.get_ref(i)?{rusqlite::types::ValueRef::Null=>serde_json::Value::Null,rusqlite::types::ValueRef::Integer(v)=>serde_json::json!(v),rusqlite::types::ValueRef::Real(v)=>serde_json::json!(v),rusqlite::types::ValueRef::Text(v)=>serde_json::json!(String::from_utf8_lossy(v)),rusqlite::types::ValueRef::Blob(v)=>serde_json::json!(BASE64.encode(v))};object.insert(name.clone(),value);}Ok(serde_json::Value::Object(object))}).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;data.insert(table.into(),serde_json::Value::Array(rows));}
  drop(c);let exported_at:String=Connection::open_in_memory().map_err(|e|e.to_string())?.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;let mut bytes=serde_json::to_vec_pretty(&serde_json::json!({"format":"purchase-sale-office-data","version":1,"exportedAt":exported_at,"data":data})).map_err(|e|e.to_string())?;bytes.push(b'\n');std::fs::write(&path,&bytes).map_err(|e|e.to_string())?;Ok(serde_json::json!({"canceled":false,"path":path.to_string_lossy(),"bytes":bytes.len()}))
}
#[tauri::command(rename="database:open-backups")]
fn database_open_backups(app:tauri::AppHandle,state:tauri::State<'_,AuthState>)->Result<(),String>{authorize_admin(&state,true)?;let dir=database_backup_dir(&app)?;std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;app.opener().open_path(dir.to_string_lossy(),None::<&str>).map_err(|e|format!("Could not open backup folder: {e}"))}
#[tauri::command(rename="database:restore")]
fn database_restore(app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  let actor=authorize_admin(&state,true)?;let Some(selected)=app.dialog().file().add_filter("SQLite database",&["sqlite","sqlite3","db"]).blocking_pick_file() else{return Ok(serde_json::json!({"canceled":true}))};let source=selected.into_path().map_err(|e|e.to_string())?;let app_data_dir=app.path().app_data_dir().map_err(|e|e.to_string())?;let active=resolve_db_path(&app_data_dir,std::env::var_os("PURCHASE_SALE_TAURI_DB_PATH").map(PathBuf::from));if source.canonicalize().ok().zip(active.canonicalize().ok()).is_some_and(|(source,active)|source==active){return Err("Choose a separate SQLite database file to restore".into())}validate_restore_database(&source)?;
  let confirm=app.dialog().message("The selected database will replace the current office data. A timestamped safety backup will be created first.").title("Restore office database?").kind(tauri_plugin_dialog::MessageDialogKind::Warning).buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel).blocking_show();if !confirm{return Ok(serde_json::json!({"canceled":true}))}
  let dir=database_backup_dir(&app)?;std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;let safety=dir.join(format!("purchase-sale-pre-restore-{}.sqlite",database_timestamp()));let mut connection=db.0.lock().map_err(|e|e.to_string())?;
  backup_connection(&connection,&safety)?;let token=database_timestamp();let staged=active.with_extension(format!("restore-{token}"));let previous=active.with_extension(format!("previous-{token}"));let source_connection=Connection::open_with_flags(&source,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e|e.to_string())?;backup_connection(&source_connection,&staged)?;source_connection.close().map_err(|(_,e)|e.to_string())?;validate_restore_database(&staged)?;
  let placeholder=Connection::open_in_memory().map_err(|e|e.to_string())?;let old=std::mem::replace(&mut *connection,placeholder);if let Err((_,error))=old.close(){*connection=open_app_database(&active)?;return Err(error.to_string())}
  for suffix in ["-wal","-shm","-journal"] {let sidecar=PathBuf::from(format!("{}{}",active.to_string_lossy(),suffix));let _=std::fs::remove_file(sidecar);}
  if let Err(error)=std::fs::rename(&active,&previous){let restored=open_app_database(&active)?;*connection=restored;return Err(error.to_string())}
  if let Err(error)=std::fs::rename(&staged,&active){let _=std::fs::rename(&previous,&active);let restored=open_app_database(&active)?;*connection=restored;return Err(error.to_string())}
  let reopened=open_app_database(&active);
  match reopened {Ok(c)=>{*connection=c;connection.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'DATABASE_RESTORE',?2)",rusqlite::params![actor,source.file_name().unwrap_or_default().to_string_lossy()]).map_err(|e|e.to_string())?;let _=std::fs::remove_file(previous);Ok(serde_json::json!({"canceled":false,"safetyBackupPath":safety.to_string_lossy()}))},Err(error)=>{let _=std::fs::rename(&previous,&active);let restored=open_app_database(&active)?;*connection=restored;Err(error)}}
}

#[tauri::command(rename = "database:verify")]
fn database_verify(db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<DatabaseVerification, String> { authorize_database_tools(&state)?; database_verify_impl(&db) }
fn database_verify_impl(db:&OfficeDb)->Result<DatabaseVerification,String>{ let c=db.0.lock().map_err(|e|e.to_string())?; let mut st=c.prepare("PRAGMA integrity_check").map_err(|e|e.to_string())?; let integrity=st.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?; let mut fk=c.prepare("PRAGMA foreign_key_check").map_err(|e|e.to_string())?; let foreign_key_violations=fk.query_map([],|r|Ok(serde_json::json!({"table":r.get::<_,String>(0)?,"rowid":r.get::<_,Option<i64>>(1)?,"parent":r.get::<_,String>(2)?,"fkid":r.get::<_,i64>(3)?}))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?; let (debits,credits):(f64,f64)=c.query_row("SELECT COALESCE(SUM(CASE WHEN opening_balance_side='DEBIT' THEN opening_balance ELSE 0 END),0),COALESCE(SUM(CASE WHEN opening_balance_side='CREDIT' THEN opening_balance ELSE 0 END),0) FROM accounts",[],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|e|e.to_string())?; let mut tables=c.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map_err(|e|e.to_string())?; let names=tables.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?; let mut table_counts=std::collections::BTreeMap::new(); for name in names {let count=c.query_row(&format!("SELECT COUNT(*) FROM \"{}\"",name.replace('"',"\"\"")),[],|r|r.get(0)).map_err(|e|e.to_string())?;table_counts.insert(name,count);} let checked_at:String=c.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",[],|r|r.get(0)).map_err(|e|e.to_string())?; Ok(DatabaseVerification{ok:integrity.len()==1&&integrity[0]=="ok"&&foreign_key_violations.is_empty(),integrity,foreign_key_violations,opening_balance_check:OpeningBalanceCheck{debits,credits,difference:debits-credits},table_counts,checked_at}) }

#[tauri::command(rename = "users:list")]
fn users_list(db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<Vec<OfficeUser>, String> {
  authorize_admin(&state, true)?;
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT username, permissions, mac_address, is_admin FROM users ORDER BY username").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| {
    let permissions: String = row.get(1)?;
    Ok(OfficeUser { username: row.get(0)?, permissions: normalize_permissions(permissions), mac_address: row.get(2)?, is_administrator: row.get::<_, i64>(3)? != 0 })
  }).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "users:save")]
fn users_save(value: serde_json::Value, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<OfficeUser, String> {
  let actor = authorize_admin(&state, true)?;
  let username = required(&json_string(&value, "username", ""), "User name")?;
  if username.chars().count() > 80 { return Err("User name must be 80 characters or fewer".into()); }
  let password = json_string(&value, "password", "");
  let raw_mac=json_string(&value,"macAddress","").trim().to_ascii_uppercase();let compact_mac=raw_mac.replace(':',"").replace('-',"");
  if !compact_mac.is_empty()&&(compact_mac.len()!=12||!compact_mac.bytes().all(|b|b.is_ascii_hexdigit())||compact_mac=="000000000000"||compact_mac=="FFFFFFFFFFFF"){return Err("Enter a valid MAC address, such as 00:1A:2B:3C:4D:5E".into())}
  let mac=if compact_mac.is_empty(){String::new()}else{compact_mac.as_bytes().chunks(2).map(|p|std::str::from_utf8(p).unwrap_or("")).collect::<Vec<_>>().join(":")};
  let requested: Vec<String> = serde_json::from_value(value.get("permissions").cloned().unwrap_or_default()).map_err(|e| e.to_string())?;
  let permissions = encode_permissions(&requested);
  if permissions.len() <= 2 { return Err("Select at least one page permission".into()); }
  if !password.is_empty() && password.len() < 8 { return Err("Passwords must be at least 8 characters".into()); }
  let mut conn = db.0.lock().map_err(|e| e.to_string())?;
  let tx = conn.transaction().map_err(|e| e.to_string())?;
  let existing: Option<(String,String)> = tx.query_row("SELECT password_hash,permissions FROM users WHERE username=?1", [&username], |r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e| e.to_string())?;
  if existing.is_none() && password.len() < 8 { return Err("New user passwords must be at least 8 characters".into()); }
  if existing.as_ref().is_some_and(|(_,p)| p.split('\u{1f}').any(|x|x=="User Rights")) && !permissions.iter().any(|p|p=="User Rights") {
    let holders: i64 = tx.query_row("SELECT COUNT(*) FROM users WHERE username<>?1 AND instr('|'||replace(permissions,char(31),'|')||'|','|User Rights|')>0", [&username], |r| r.get(0)).map_err(|e|e.to_string())?;
    if holders == 0 { return Err("At least one user must retain User Rights".into()); }
  }
  let hash = if password.is_empty() { existing.as_ref().map(|v|v.0.clone()).unwrap_or_default() } else { hash_password(&password) };
  let joined = permissions.join("\u{1f}");
  tx.execute("INSERT INTO users(username,password_hash,permissions,mac_address) VALUES(?1,?2,?3,?4) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,permissions=excluded.permissions,mac_address=excluded.mac_address", rusqlite::params![username,hash,joined,mac]).map_err(|e|e.to_string())?;
  audit(&tx, if existing.is_some(){"USER_UPDATE"}else{"USER_SAVE"}, &username)?;
  let row = tx.query_row("SELECT username,permissions,mac_address,is_admin FROM users WHERE username=?1", [&username], |r| { let p:String=r.get(1)?; Ok(OfficeUser{username:r.get(0)?,permissions:normalize_permissions(p),mac_address:r.get(2)?,is_administrator:r.get::<_,i64>(3)?!=0}) }).map_err(|e|e.to_string())?;
  tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()", [&actor]).map_err(|e|e.to_string())?;
  tx.commit().map_err(|e|e.to_string())?;
  Ok(row)
}

#[tauri::command(rename = "users:remove")]
fn users_remove(username: String, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<(), String> {
  let actor = authorize_admin(&state, true)?; let username=username.trim().to_owned();
  let signed = state.0.lock().map_err(|e|e.to_string())?.session.as_ref().map(|s|s.username.clone()).unwrap_or_default();
  if username == signed { return Err("You cannot delete the signed-in user".into()); }
  let mut conn=db.0.lock().map_err(|e|e.to_string())?; let tx=conn.transaction().map_err(|e|e.to_string())?;
  let count:i64=tx.query_row("SELECT COUNT(*) FROM users",[],|r|r.get(0)).map_err(|e|e.to_string())?;
  if count<=1{return Err("The last user account cannot be deleted".into())}
  let target:Option<i64>=tx.query_row("SELECT is_admin FROM users WHERE username=?1",[&username],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
  let admin=target.ok_or("User does not exist")?;
  if admin!=0 {let another:i64=tx.query_row("SELECT COUNT(*) FROM users WHERE username<>?1 AND is_admin=1",[&username],|r|r.get(0)).map_err(|e|e.to_string())?;if another==0{return Err("At least one administrator account must remain".into())}}
  tx.execute("DELETE FROM users WHERE username=?1",[&username]).map_err(|e|e.to_string())?;
  tx.execute("UPDATE authorized_devices SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username=?1 AND revoked_at=''",[&username]).map_err(|e|e.to_string())?;
  audit(&tx,"USER_DELETE",&username)?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[actor]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())
}

#[tauri::command(rename = "devices:list")]
fn devices_list(db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<Vec<AuthorizedDevice>, String> {
  authorize_admin(&state, true)?;
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT device_id, username, name, certificate_fingerprint, created_at, revoked_at FROM authorized_devices ORDER BY created_at DESC").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| Ok(AuthorizedDevice { device_id: row.get(0)?, username: row.get(1)?, name: row.get(2)?, fingerprint: row.get(3)?, created_at: row.get(4)?, revoked_at: row.get(5)? })).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "devices:revoke")]
fn devices_revoke(device_id: String, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<(), String> {
  let actor=authorize_admin(&state,true)?;let mut conn=db.0.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;
  let device:Option<(String,String)>=tx.query_row("SELECT name,username FROM authorized_devices WHERE device_id=?1 AND revoked_at=''",[&device_id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;
  let (name,username)=device.ok_or("Device is already revoked or does not exist")?;
  tx.execute("UPDATE authorized_devices SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE device_id=?1",[&device_id]).map_err(|e|e.to_string())?;
  audit(&tx,"DEVICE_REVOKE",&format!("{name} · {username}"))?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[actor]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())
}

fn device_authority(app: &tauri::AppHandle) -> Result<(PKey<Private>, X509), String> {
  let dir=app.path().app_data_dir().map_err(|e|e.to_string())?.join("office-device-authority");std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
  let key_path=dir.join("authority-key.pem");let cert_path=dir.join("authority-cert.pem");
  if key_path.exists()&&cert_path.exists(){let key=PKey::private_key_from_pem(&std::fs::read(key_path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let cert=X509::from_pem(&std::fs::read(cert_path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;return Ok((key,cert))}
  let key=PKey::from_rsa(Rsa::generate(3072).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let mut name=X509NameBuilder::new().map_err(|e|e.to_string())?;name.append_entry_by_text("CN","TradeLedger Office Device Authority").map_err(|e|e.to_string())?;let name=name.build();let mut b=X509::builder().map_err(|e|e.to_string())?;b.set_version(2).map_err(|e|e.to_string())?;b.set_subject_name(&name).map_err(|e|e.to_string())?;b.set_issuer_name(&name).map_err(|e|e.to_string())?;b.set_pubkey(&key).map_err(|e|e.to_string())?;let not_before=Asn1Time::days_from_now(0).map_err(|e|e.to_string())?;let not_after=Asn1Time::days_from_now(3650).map_err(|e|e.to_string())?;b.set_not_before(&not_before).map_err(|e|e.to_string())?;b.set_not_after(&not_after).map_err(|e|e.to_string())?;
  let mut constraints=BasicConstraints::new();constraints.critical().ca().pathlen(0);b.append_extension(constraints.build().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let mut usage=KeyUsage::new();usage.critical().key_cert_sign().crl_sign();b.append_extension(usage.build().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;b.sign(&key,MessageDigest::sha256()).map_err(|e|e.to_string())?;let cert=b.build();
  std::fs::write(&key_path,key.private_key_to_pem_pkcs8().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;std::fs::write(&cert_path,cert.to_pem().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
  #[cfg(unix)] { use std::os::unix::fs::PermissionsExt;std::fs::set_permissions(key_path,std::fs::Permissions::from_mode(0o600)).map_err(|e|e.to_string())?; }
  Ok((key,cert))
}

#[tauri::command(rename="devices:create")]
async fn devices_create(value:serde_json::Value,app:tauri::AppHandle,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{let actor=authorize_admin(&state,true)?;let value=value;let app=app.clone();let db=OfficeDb(db.0.clone());let actor=actor.to_owned();tauri::async_runtime::spawn_blocking(move||devices_create_impl(value,&app,&db,&actor)).await.map_err(|e|e.to_string())?}
fn devices_create_impl(value:serde_json::Value,app:&tauri::AppHandle,db:&OfficeDb,actor:&str)->Result<serde_json::Value,String>{
  let username=required(&json_string(&value,"username",""),"User name")?;let name=required(&json_string(&value,"name",""),"Device name")?;
  let mut idbytes=[0u8;16];rand::thread_rng().fill_bytes(&mut idbytes);let device_id=format!("{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-4{:x}{:x}-{:x}{:x}{:x}{:x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",idbytes[0],idbytes[1],idbytes[2],idbytes[3],idbytes[4],idbytes[5],idbytes[6]&15,idbytes[7]&3|8,idbytes[8]&15,idbytes[9]&15,idbytes[10]&15,idbytes[11]&15,idbytes[10],idbytes[11],idbytes[12],idbytes[13],idbytes[14],idbytes[15]);
  let mut passbytes=[0u8;24];rand::thread_rng().fill_bytes(&mut passbytes);let passphrase=URL_SAFE_NO_PAD.encode(passbytes);let key=PKey::from_rsa(Rsa::generate(3072).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let(ca_key,ca_cert)=device_authority(&app)?;let mut n=X509NameBuilder::new().map_err(|e|e.to_string())?;n.append_entry_by_text("CN",&format!("TradeLedger device {device_id}")).map_err(|e|e.to_string())?;let subject=n.build();let mut b=X509::builder().map_err(|e|e.to_string())?;b.set_version(2).map_err(|e|e.to_string())?;b.set_subject_name(&subject).map_err(|e|e.to_string())?;b.set_issuer_name(ca_cert.subject_name()).map_err(|e|e.to_string())?;b.set_pubkey(&key).map_err(|e|e.to_string())?;let not_before=Asn1Time::days_from_now(0).map_err(|e|e.to_string())?;let not_after=Asn1Time::days_from_now(730).map_err(|e|e.to_string())?;b.set_not_before(&not_before).map_err(|e|e.to_string())?;b.set_not_after(&not_after).map_err(|e|e.to_string())?;let mut constraints=BasicConstraints::new();constraints.critical();b.append_extension(constraints.build().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let mut usage=KeyUsage::new();usage.critical().digital_signature().key_encipherment();b.append_extension(usage.build().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let mut extended_usage=ExtendedKeyUsage::new();extended_usage.critical().client_auth();b.append_extension(extended_usage.build().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;b.sign(&ca_key,MessageDigest::sha256()).map_err(|e|e.to_string())?;let cert=b.build();let der=cert.to_der().map_err(|e|e.to_string())?;let fingerprint=openssl::sha::sha256(&der).iter().map(|b|format!("{b:02X}")).collect::<Vec<_>>().join(":");let certificate=String::from_utf8(cert.to_pem().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let encrypted=key.private_key_to_pem_pkcs8_passphrase(openssl::symm::Cipher::aes_256_cbc(),passphrase.as_bytes()).map_err(|e|e.to_string())?;let encrypted=String::from_utf8(encrypted).map_err(|e|e.to_string())?;
  let bundle=serde_json::json!({"version":1,"deviceId":device_id,"username":username,"name":name,"certificate":certificate,"encryptedPrivateKey":encrypted});
  let Some(path)=app.dialog().file().set_title("Save device credential").set_file_name(format!("tradeledger-device-{device_id}.json")).add_filter("JSON credential", &["json"]).blocking_save_file() else{return Err("Device credential download canceled".into())};
  let path=path.into_path().map_err(|e|e.to_string())?;std::fs::write(&path,serde_json::to_vec_pretty(&bundle).map_err(|e|e.to_string())?).map_err(|e|format!("Could not save device credential: {e}"))?;
  let mut conn=db.0.lock().map_err(|e|e.to_string())?;let tx=conn.transaction().map_err(|e|e.to_string())?;let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM users WHERE username=?1)",[&username],|r|r.get(0)).map_err(|e|e.to_string())?;if !exists{return Err("Select a saved user for this device".into())}let created:String=tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",[],|r|r.get(0)).map_err(|e|e.to_string())?;tx.execute("INSERT INTO authorized_devices(device_id,username,name,certificate_fingerprint,created_at) VALUES(?1,?2,?3,?4,?5)",rusqlite::params![device_id,username,name,fingerprint,created]).map_err(|e|e.to_string())?;audit(&tx,"DEVICE_ENROLL",&format!("{name} · {username}"))?;tx.execute("UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",[actor]).map_err(|e|e.to_string())?;tx.commit().map_err(|e|e.to_string())?;
  Ok(serde_json::json!({"device":{"deviceId":device_id,"username":username,"name":name,"fingerprint":fingerprint,"createdAt":created,"revokedAt":""},"bundle":bundle,"passphrase":passphrase}))
}

#[tauri::command(rename="device:import-credential")]
fn device_import_credential(app:tauri::AppHandle,value:serde_json::Value)->Result<serde_json::Value,String>{
  let bundle:serde_json::Value=serde_json::from_str(&json_string(&value,"bundle","" )).map_err(|_|"This is not a valid TradeLedger device credential file")?;
  if bundle["version"].as_i64()!=Some(1)||!bundle["certificate"].is_string()||!bundle["encryptedPrivateKey"].is_string(){return Err("This is not a valid TradeLedger device credential file".into())}
  let cert_text=bundle["certificate"].as_str().unwrap();let cert=X509::from_pem(cert_text.as_bytes()).map_err(|_|"This is not a valid device certificate")?;let encrypted=bundle["encryptedPrivateKey"].as_str().unwrap();let key=PKey::private_key_from_pem_passphrase(encrypted.as_bytes(),json_string(&value,"passphrase","").as_bytes()).map_err(|_|"Unable to decrypt the device private key")?;
  let cert_pub=cert.public_key().map_err(|e|e.to_string())?.public_key_to_der().map_err(|e|e.to_string())?;let key_pub=key.public_key_to_der().map_err(|e|e.to_string())?;if cert_pub!=key_pub{return Err("The device credential does not contain a matching private key and certificate".into())}
  let private=String::from_utf8(key.private_key_to_pem_pkcs8().map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;let saved=serde_json::json!({"certificate":cert_text,"privateKey":private}).to_string();save_device_credential(&app,&saved)?;
  Ok(serde_json::json!({"deviceId":bundle["deviceId"],"username":bundle["username"],"name":bundle["name"]}))
}

#[tauri::command(rename = "company:get")]
fn company_get(db:tauri::State<'_,OfficeDb>)->Result<CompanyProfile,String>{company_get_impl(&db)}
fn company_get_impl(db:&OfficeDb)->Result<CompanyProfile,String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  connection.query_row("SELECT name, address, phone, fiscal_year, logo_path FROM company_profile WHERE id=1", [], |row| Ok(CompanyProfile { name: row.get(0)?, address: row.get(1)?, phone: row.get(2)?, fiscal_year: row.get(3)?, logo_path: row.get(4)? }))
    .or_else(|error| if matches!(error, rusqlite::Error::QueryReturnedNoRows) { Ok(CompanyProfile { name: String::new(), address: String::new(), phone: String::new(), fiscal_year: String::new(), logo_path: String::new() }) } else { Err(error) }).map_err(|error| error.to_string())
}

#[tauri::command(rename = "company:logo")]
fn company_logo(db:tauri::State<'_,OfficeDb>)->Result<Option<String>,String>{company_logo_impl(&db)}
fn company_logo_impl(db:&OfficeDb)->Result<Option<String>,String> {
  let profile = company_get_impl(&db)?;
  let path = Path::new(&profile.logo_path);
  if !path.is_absolute() { return Ok(None); }
  let mime = match path.extension().and_then(|extension| extension.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
    "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "webp" => "image/webp", _ => return Ok(None),
  };
  let metadata = match std::fs::metadata(path) { Ok(value) => value, Err(_) => return Ok(None) };
  if metadata.len() > 4 * 1024 * 1024 { return Ok(None); }
  let bytes = match std::fs::read(path) { Ok(value) if value.len() <= 4 * 1024 * 1024 => value, _ => return Ok(None) };
  use std::fmt::Write;
  let mut encoded = String::new();
  const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for chunk in bytes.chunks(3) {
    let n = ((chunk[0] as u32) << 16) | ((chunk.get(1).copied().unwrap_or(0) as u32) << 8) | chunk.get(2).copied().unwrap_or(0) as u32;
    let _ = write!(&mut encoded, "{}{}{}{}", TABLE[((n >> 18) & 63) as usize] as char, TABLE[((n >> 12) & 63) as usize] as char, if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' }, if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
  }
  Ok(Some(format!("data:{mime};base64,{encoded}")))
}

#[tauri::command(rename = "dashboard:get")]
fn dashboard_get(db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<Dashboard,String>{
  let session=state.0.lock().map_err(|e|e.to_string())?.session.clone().ok_or("Please sign in to continue")?;
  if !session.permissions.iter().any(|p|p=="Overview"){return Err("Your account does not have permission for this operation".into())}
  dashboard_get_impl(&db,&session.permissions)
}
#[tauri::command(rename = "dashboard:preferences:get")]
fn dashboard_preferences_get(db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  let session=state.0.lock().map_err(|e|e.to_string())?.session.clone().ok_or("Please sign in to continue")?;
  if !session.permissions.iter().any(|p|p=="Overview"){return Err("Your account does not have permission for this operation".into())}
  let conn=db.0.lock().map_err(|e|e.to_string())?;let row:Option<(String,String)>=conn.query_row("SELECT pinned_tasks,pinned_snapshot FROM dashboard_preferences WHERE username=?1",[&session.username],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e|e.to_string())?;let(tasks,snapshot)=row.unwrap_or_else(||("[\"purchase\",\"sale\",\"payment\",\"rateList\"]".into(),"[]".into()));Ok(serde_json::json!({"pinnedTasks":serde_json::from_str::<Vec<String>>(&tasks).unwrap_or_default(),"pinnedSnapshot":serde_json::from_str::<Vec<String>>(&snapshot).unwrap_or_default()}))
}
#[tauri::command(rename = "dashboard:preferences:save")]
fn dashboard_preferences_save(value:serde_json::Value,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>,app:tauri::AppHandle)->Result<serde_json::Value,String>{
  let session=state.0.lock().map_err(|e|e.to_string())?.session.clone().ok_or("Please sign in to continue")?;if !session.permissions.iter().any(|p|p=="Overview"){return Err("Your account does not have permission for this operation".into())}let tasks:Vec<String>=serde_json::from_value(value.get("pinnedTasks").cloned().ok_or("Pinned pages are required")?).map_err(|e|e.to_string())?;let snapshot:Vec<String>=serde_json::from_value(value.get("pinnedSnapshot").cloned().ok_or("Pinned values are required")?).map_err(|e|e.to_string())?;let task_json=serde_json::to_string(&tasks).map_err(|e|e.to_string())?;let snapshot_json=serde_json::to_string(&snapshot).map_err(|e|e.to_string())?;let conn=db.0.lock().map_err(|e|e.to_string())?;conn.execute("INSERT INTO dashboard_preferences(username,pinned_tasks,pinned_snapshot) VALUES(?1,?2,?3) ON CONFLICT(username) DO UPDATE SET pinned_tasks=excluded.pinned_tasks,pinned_snapshot=excluded.pinned_snapshot",rusqlite::params![session.username,task_json,snapshot_json]).map_err(|e|e.to_string())?;drop(conn);let _=app.emit("sync:data-changed",());Ok(serde_json::json!({"pinnedTasks":tasks,"pinnedSnapshot":snapshot}))
}
fn dashboard_get_impl(db:&OfficeDb,permissions:&[String])->Result<Dashboard,String>{
  let has=|options:&[&str]|options.iter().any(|option|permissions.iter().any(|p|p==option));
  let can_accounts=has(&["Chart of Accounts","Purchase Challans","Sale Challans","Journal Voucher","Payment / Receipt","Reports"]);
  let can_items=has(&["Items","Purchase Challans","Sale Challans","Reports"]);
  let can_purchases=has(&["Purchase Challans","Reports"]);
  let can_sales=has(&["Sale Challans","Reports"]);
  let can_stock=has(&["Items","Purchase Challans","Sale Challans","Reports","Transfer","Item Opening Balances"]);
  let connection=db.0.lock().map_err(|e|e.to_string())?;
  let today:String=connection.query_row("SELECT date('now','+5 hours')",[],|r|r.get(0)).map_err(|e|e.to_string())?;
  let count=|table:&str|->Result<i64,String>{connection.query_row(&format!("SELECT COUNT(*) FROM {table}"),[],|r|r.get(0)).map_err(|e|e.to_string())};
  let accounts=if can_accounts{Some(count("accounts")?)}else{None};
  let items=if can_items{Some(count("items")?)}else{None};
  let purchases_today=if can_purchases{Some(connection.query_row("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='PURCHASE' AND date=?1",[&today],|r|r.get(0)).map_err(|e|e.to_string())?)}else{None};
  let sales_today=if can_sales{Some(connection.query_row("SELECT COALESCE(SUM(total),0) FROM challans WHERE type='SALE' AND date=?1",[&today],|r|r.get(0)).map_err(|e|e.to_string())?)}else{None};
  let challans_today=if can_purchases||can_sales{
    let filter=match(can_purchases,can_sales){(true,true)=>"type IN ('PURCHASE','SALE')",(true,false)=>"type='PURCHASE'",(false,true)=>"type='SALE'",(false,false)=>unreachable!()};
    Some(connection.query_row(&format!("SELECT COUNT(*) FROM challans WHERE date=?1 AND {filter}"),[&today],|r|r.get(0)).map_err(|e|e.to_string())?)
  }else{None};
  let mut brand_totals=Vec::new();
  if can_purchases||can_sales{
    let mut statement=connection.prepare("SELECT COALESCE(NULLIF(TRIM(cl.brand),''),NULLIF(TRIM((SELECT iba.brand FROM item_brand_assignments iba WHERE iba.item_code=cl.item_code ORDER BY iba.rowid LIMIT 1)),''),NULLIF(TRIM(i.brand),''),'Unbranded'),SUM(CASE WHEN c.type='PURCHASE' THEN cl.amount ELSE 0 END),SUM(CASE WHEN c.type='SALE' THEN cl.amount ELSE 0 END) FROM challan_lines cl JOIN challans c ON c.number=cl.challan_number LEFT JOIN items i ON i.code=cl.item_code WHERE c.date=?1 AND c.type IN ('PURCHASE','SALE') GROUP BY 1 ORDER BY 1 COLLATE NOCASE").map_err(|e|e.to_string())?;
    brand_totals=statement.query_map([&today],|r|Ok(BrandTotal{brand:r.get(0)?,purchases:if can_purchases{r.get(1)?}else{None},sales:if can_sales{r.get(2)?}else{None}})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
  }
  let recent=if can_purchases||can_sales{
    let filter=match(can_purchases,can_sales){(true,true)=>"type IN ('PURCHASE','SALE')",(true,false)=>"type='PURCHASE'",(false,true)=>"type='SALE'",(false,false)=>unreachable!()};
    let mut statement=connection.prepare(&format!("SELECT number,type,date,party,total FROM challans WHERE {filter} ORDER BY date DESC,number DESC LIMIT 8")).map_err(|e|e.to_string())?;
    statement.query_map([],|r|Ok(RecentChallan{number:r.get(0)?,kind:r.get(1)?,date:r.get(2)?,party:r.get(3)?,total:r.get(4)?})).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?
  }else{Vec::new()};
  let stocked_items=if can_stock{Some(connection.query_row("SELECT COUNT(*) FROM (SELECT item_code FROM stock_movements GROUP BY item_code HAVING SUM(quantity)>0)",[],|r|r.get(0)).map_err(|e|e.to_string())?)}else{None};
  Ok(Dashboard{today,counts:DashboardCounts{accounts,items,purchases_today,sales_today,challans_today},brand_totals,recent,can_see_recent:can_purchases||can_sales,stocked_items})
}

#[tauri::command(rename = "stock:locations")]
fn stock_locations(db: tauri::State<'_, OfficeDb>) -> Result<Vec<String>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT name FROM locations ORDER BY name COLLATE NOCASE").map_err(|error| error.to_string())?;
  statement.query_map([], |row| row.get(0)).map_err(|error| error.to_string())?
    .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "stock:quantity")]
fn stock_quantity(item_code: String, location: String, db: tauri::State<'_, OfficeDb>) -> Result<f64, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  connection.query_row("SELECT COALESCE(SUM(quantity), 0) FROM stock_movements WHERE item_code=?1 AND location=?2", [&item_code, &location], |row| row.get(0))
    .map_err(|error| error.to_string())
}

#[tauri::command(rename = "stock:movements")]
fn stock_movements(db: tauri::State<'_, OfficeDb>) -> Result<Vec<StockMovement>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT m.id, m.date, m.document, m.type, m.item_code, m.location, m.quantity, m.rate, m.amount, COALESCE(t.brand,''), COALESCE(t.category,'') FROM stock_movements m LEFT JOIN stock_transfers t ON t.transfer_id=m.document ORDER BY m.date DESC, m.id DESC").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| Ok(StockMovement {
    id: row.get(0)?, date: row.get(1)?, document: row.get(2)?, movement_type: row.get(3)?,
    item_code: row.get(4)?, location: row.get(5)?, quantity: row.get(6)?, rate: row.get(7)?, amount: row.get(8)?, brand: row.get(9)?, category: row.get(10)?,
  })).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "stock:openings")]
fn stock_openings(db: tauri::State<'_, OfficeDb>) -> Result<Vec<OpeningBalance>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT m.id, m.date, m.document, m.item_code, i.description, m.location, m.quantity, m.rate, m.amount FROM stock_movements m LEFT JOIN items i ON i.code=m.item_code WHERE m.type='OPENING' ORDER BY m.id DESC").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| Ok(OpeningBalance {
    id: row.get(0)?, date: row.get(1)?, document: row.get(2)?, item_code: row.get(3)?,
    item_description: row.get(4)?, location: row.get(5)?, quantity: row.get(6)?, rate: row.get(7)?, amount: row.get(8)?,
  })).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "items:attributes")]
fn items_attributes(db: tauri::State<'_, OfficeDb>) -> Result<ItemAttributes, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut brands_statement = connection.prepare("SELECT name FROM item_brands ORDER BY name COLLATE NOCASE").map_err(|error| error.to_string())?;
  let brands = brands_statement.query_map([], |row| row.get(0)).map_err(|error| error.to_string())?
    .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
  let mut categories_statement = connection.prepare("SELECT name FROM item_categories ORDER BY name COLLATE NOCASE").map_err(|error| error.to_string())?;
  let categories = categories_statement.query_map([], |row| row.get(0)).map_err(|error| error.to_string())?
    .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
  let units={let mut s=connection.prepare("SELECT name FROM item_units UNION SELECT unit AS name FROM items WHERE trim(unit)<>'' ORDER BY name COLLATE NOCASE").map_err(|e|e.to_string())?;s.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<String>,_>>().map_err(|e|e.to_string())?};
  Ok(ItemAttributes { brands, categories, units })
}

#[tauri::command(rename = "items:categories")]
fn items_categories(db: tauri::State<'_, OfficeDb>) -> Result<Vec<ItemCategory>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT rowid, name, description FROM item_categories ORDER BY name COLLATE NOCASE").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| Ok(ItemCategory { id: row.get(0)?, name: row.get(1)?, description: row.get(2)? }))
    .map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "items:brand:usage")]
fn items_brand_usage(name: String, db: tauri::State<'_, OfficeDb>) -> Result<ItemBrandUsage, String> {
  let value = name.trim();
  if value.is_empty() { return Err("Brand is required".into()); }
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let items = connection.query_row("SELECT COUNT(DISTINCT item_code) FROM item_brand_assignments WHERE brand=?1", [&value], |row| row.get(0)).map_err(|error| error.to_string())?;
  let challan_lines = connection.query_row("SELECT COUNT(*) FROM challan_lines WHERE brand=?1", [&value], |row| row.get(0)).map_err(|error| error.to_string())?;
  Ok(ItemBrandUsage { items, challan_lines })
}

fn presets_list_impl(db: &OfficeDb) -> Result<Vec<UserPermissionPreset>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT name, description, permissions FROM user_permission_presets ORDER BY name").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| {
    let permissions: String = row.get(2)?;
    Ok(UserPermissionPreset {
      name: row.get(0)?, description: row.get(1)?,
      permissions: permissions.split('\u{1f}').filter(|value| !value.is_empty()).map(str::to_owned).collect(),
    })
  }).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

fn ensure_preset_name_available(
  tx: &rusqlite::Transaction<'_>,
  original: &str,
  name: &str,
) -> Result<(), String> {
  if !original.is_empty() {
    let original_exists: bool = tx.query_row(
      "SELECT EXISTS(SELECT 1 FROM user_permission_presets WHERE name=?1)",
      [original],
      |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if !original_exists {
      return Err("Permission preset no longer exists".into());
    }
  }
  if original != name {
    let name_exists: bool = tx.query_row(
      "SELECT EXISTS(SELECT 1 FROM user_permission_presets WHERE name=?1)",
      [name],
      |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if name_exists {
      return Err("A permission preset with that name already exists".into());
    }
  }
  Ok(())
}

fn presets_save_impl(
  value: serde_json::Value,
  db: &OfficeDb,
  actor: &str,
) -> Result<Vec<UserPermissionPreset>, String> {
  let name = required(&json_string(&value, "name", ""), "Preset name")?;
  let original = json_string(&value, "originalName", "").trim().to_owned();
  let description = json_string(&value, "description", "");
  let requested: Vec<String> = serde_json::from_value(
    value.get("permissions").cloned().unwrap_or_default(),
  ).map_err(|error| error.to_string())?;
  let permissions = encode_permissions(&requested);
  let joined = permissions.join("\u{1f}");
  let mut connection = db.0.lock().map_err(|error| error.to_string())?;
  let tx = connection.transaction().map_err(|error| error.to_string())?;
  ensure_preset_name_available(&tx, &original, &name)?;
  if !original.is_empty() && original != name {
    tx.execute(
      "DELETE FROM user_permission_presets WHERE name=?1",
      [&original],
    ).map_err(|error| error.to_string())?;
  }
  tx.execute(
    "INSERT INTO user_permission_presets(name,description,permissions) VALUES(?1,?2,?3) ON CONFLICT(name) DO UPDATE SET description=excluded.description,permissions=excluded.permissions",
    rusqlite::params![name, description, joined],
  ).map_err(|error| error.to_string())?;
  audit(
    &tx,
    "PERMISSION_PRESET_SAVE",
    &if !original.is_empty() && original != name {
      format!("{original} → {name}")
    } else {
      name.clone()
    },
  )?;
  tx.execute(
    "UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",
    [actor],
  ).map_err(|error| error.to_string())?;
  tx.commit().map_err(|error| error.to_string())?;
  drop(connection);
  presets_list_impl(db)
}

fn presets_remove_impl(
  name: &str,
  db: &OfficeDb,
  actor: &str,
  audit_action: &str,
) -> Result<Vec<UserPermissionPreset>, String> {
  let name = name.trim();
  let mut connection = db.0.lock().map_err(|error| error.to_string())?;
  let tx = connection.transaction().map_err(|error| error.to_string())?;
  if tx.execute(
    "DELETE FROM user_permission_presets WHERE name=?1",
    [name],
  ).map_err(|error| error.to_string())? == 0 {
    return Err("Permission preset does not exist".into());
  }
  audit(&tx, audit_action, name)?;
  tx.execute(
    "UPDATE audit_events SET username=?1 WHERE id=last_insert_rowid()",
    [actor],
  ).map_err(|error| error.to_string())?;
  tx.commit().map_err(|error| error.to_string())?;
  drop(connection);
  presets_list_impl(db)
}

#[tauri::command(rename = "presets:list")]
fn presets_list(db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<Vec<UserPermissionPreset>, String> {
  authorize_admin(&state, true)?;
  presets_list_impl(&db)
}

#[tauri::command(rename = "presets:save")]
fn presets_save(value: serde_json::Value, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<Vec<UserPermissionPreset>, String> {
  let actor = authorize_admin(&state, true)?;
  presets_save_impl(value, &db, &actor)
}

#[tauri::command(rename = "presets:remove")]
fn presets_remove(name: String, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<Vec<UserPermissionPreset>, String> {
  let actor = authorize_admin(&state, true)?;
  presets_remove_impl(&name, &db, &actor, "PERMISSION_PRESET_DELETE")
}

#[tauri::command(rename = "audit:list")]
fn audit_list(db: tauri::State<'_, OfficeDb>) -> Result<Vec<AuditEvent>, String> {
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT event_time, username, action, details FROM audit_events ORDER BY id DESC LIMIT 1000").map_err(|error| error.to_string())?;
  let rows = statement.query_map([], |row| Ok(AuditEvent {
    event_time: row.get(0)?, username: row.get(1)?, action: row.get(2)?, details: row.get(3)?,
  })).map_err(|error| error.to_string())?;
  rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
}

#[tauri::command(rename = "audit:dependencies")]
fn audit_dependencies(db: tauri::State<'_, OfficeDb>) -> Result<Vec<DataDependency>, String> { audit_dependencies_impl(&db) }
fn audit_dependencies_impl(db:&OfficeDb)->Result<Vec<DataDependency>,String>{
  let connection = db.0.lock().map_err(|error| error.to_string())?;
  let mut statement = connection.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map_err(|error| error.to_string())?;
  let tables = statement.query_map([], |row| row.get::<_, String>(0)).map_err(|error| error.to_string())?
    .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
  let mut dependencies = Vec::new();
  for source_table in tables {
    let query = format!("PRAGMA foreign_key_list(\"{}\")", source_table.replace('"', "\"\""));
    let mut foreign_keys = connection.prepare(&query).map_err(|error| error.to_string())?;
    let keys = foreign_keys.query_map([], |row| Ok((row.get::<_, String>(2)?, row.get::<_, String>(3)?, row.get::<_, String>(4)?, row.get::<_, String>(6)?, row.get::<_, String>(5)?)))
      .map_err(|error| error.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
    for (target_table, source_field, target_field, on_update, on_delete) in keys {
      let count_query = format!("SELECT COUNT(*) FROM \"{}\" s JOIN \"{}\" t ON s.\"{}\"=t.\"{}\"", source_table, target_table, source_field, if target_field.is_empty() { "rowid" } else { &target_field });
      let count: i64 = connection.query_row(&count_query, [], |row| row.get(0)).map_err(|error| error.to_string())?;
      let effect = |action: &str, op: &str| match op.to_uppercase().as_str() {
        "CASCADE" => format!("{} changes propagate to dependents", action),
        "SET NULL" => format!("{} clears the dependent field", action),
        "SET DEFAULT" => format!("{} resets the dependent field", action),
        _ => format!("{} is blocked while dependent rows exist", action),
      };
      dependencies.push(DataDependency {
        source_table: source_table.clone(), source_field, target_table,
        target_field: if target_field.is_empty() { "rowid".into() } else { target_field },
        kind: "Enforced reference".into(),
        behavior: format!("On delete: {}. On update: {}.", effect("deleting the target", &on_delete), effect("target key changes", &on_update)),
        count, resolved_count: count,
      });
    }
  }
  // These are durable app-level links. They are intentionally not SQLite FKs
  // because legacy records can contain unresolved names and saved snapshots.
  let app_links = [
    ("accounts", "parent_code", "accounts", "code", "Account hierarchy", "Parent accounts cannot be deleted while child accounts exist.", "SELECT COUNT(*) FROM accounts WHERE parent_code IS NOT NULL AND trim(parent_code)<>''", "SELECT COUNT(*) FROM accounts s JOIN accounts t ON s.parent_code=t.code"),
    ("challan_lines", "challan_number", "challans", "number", "Challan lines", "Lines are removed with their challan.", "SELECT COUNT(*) FROM challan_lines", "SELECT COUNT(*) FROM challan_lines s JOIN challans t ON s.challan_number=t.number"),
    ("challan_lines", "item_code", "items", "code", "Item reference", "Saved item code and label are snapshots; unresolved references may remain.", "SELECT COUNT(*) FROM challan_lines WHERE item_code IS NOT NULL AND trim(item_code)<>''", "SELECT COUNT(*) FROM challan_lines s JOIN items t ON s.item_code=t.code"),
    ("challans", "party", "accounts", "code", "Party reference", "Party codes are stored on the challan and may be unresolved.", "SELECT COUNT(*) FROM challans WHERE trim(party)<>''", "SELECT COUNT(*) FROM challans s JOIN accounts t ON s.party=t.code"),
    ("challans", "location", "locations", "name", "Location reference", "Location names are stored on the challan; deletion is blocked while referenced.", "SELECT COUNT(*) FROM challans WHERE trim(location)<>''", "SELECT COUNT(*) FROM challans s JOIN locations t ON s.location=t.name"),
    ("payment_allocations", "voucher_number", "vouchers", "number", "Bill allocation", "Allocations are removed or reversed with their voucher.", "SELECT COUNT(*) FROM payment_allocations", "SELECT COUNT(*) FROM payment_allocations s JOIN vouchers t ON s.voucher_number=t.number"),
    ("payment_allocations", "challan_number", "challans", "number", "Bill allocation", "Allocations are removed or reversed with their voucher; challan removal is blocked while active allocations exist.", "SELECT COUNT(*) FROM payment_allocations WHERE reversed=0", "SELECT COUNT(*) FROM payment_allocations s JOIN challans t ON s.challan_number=t.number WHERE s.reversed=0"),
    ("voucher_lines", "voucher_number", "vouchers", "number", "Voucher lines", "Lines are replaced or removed with their voucher.", "SELECT COUNT(*) FROM voucher_lines", "SELECT COUNT(*) FROM voucher_lines s JOIN vouchers t ON s.voucher_number=t.number"),
    ("voucher_lines", "account_code", "accounts", "code", "Account posting", "Posted account codes are retained as saved references.", "SELECT COUNT(*) FROM voucher_lines WHERE trim(account_code)<>''", "SELECT COUNT(*) FROM voucher_lines s JOIN accounts t ON s.account_code=t.code"),
    ("vouchers", "source_challan", "challans", "number", "Generated voucher", "Automatic voucher is maintained with its source challan.", "SELECT COUNT(*) FROM vouchers WHERE is_auto<>0 AND trim(source_challan)<>''", "SELECT COUNT(*) FROM vouchers s JOIN challans t ON s.source_challan=t.number WHERE s.is_auto<>0"),
    ("stock_transfers", "item_code", "items", "code", "Transferred item", "Item deletion is blocked while transfer history exists.", "SELECT COUNT(*) FROM stock_transfers", "SELECT COUNT(*) FROM stock_transfers s JOIN items t ON s.item_code=t.code"),
    ("stock_movements", "item_code", "items", "code", "Stock movement", "Item deletion is blocked while stock movement history exists.", "SELECT COUNT(*) FROM stock_movements WHERE trim(item_code)<>''", "SELECT COUNT(*) FROM stock_movements s JOIN items t ON s.item_code=t.code"),
  ];
  for (source_table, source_field, target_table, target_field, kind, behavior, count_sql, resolved_sql) in app_links {
    let count: i64 = connection.query_row(count_sql, [], |row| row.get(0)).map_err(|error| error.to_string())?;
    let resolved_count: i64 = connection.query_row(resolved_sql, [], |row| row.get(0)).map_err(|error| error.to_string())?;
    dependencies.push(DataDependency { source_table: source_table.into(), source_field: source_field.into(), target_table: target_table.into(), target_field: target_field.into(), kind: kind.into(), behavior: behavior.into(), count, resolved_count });
  }
  dependencies.sort_by(|a, b| a.source_table.cmp(&b.source_table).then(a.source_field.cmp(&b.source_field)));
  Ok(dependencies)
}

#[tauri::command(rename = "app:quit")]
fn app_quit(app: tauri::AppHandle) -> Result<(), String> {
  app.exit(0);
  Ok(())
}

#[tauri::command(rename = "app:can-open-devtools")]
fn app_can_open_dev_tools() -> bool {
  cfg!(debug_assertions)
}

#[tauri::command(rename = "app:open-external-url")]
fn app_open_external_url(url: String, app: tauri::AppHandle) -> Result<(), String> {
  let parsed = url::Url::parse(url.trim()).map_err(|_| "External link is invalid")?;
  let whatsapp_link = parsed.host_str() == Some("web.whatsapp.com");
  if parsed.scheme() != "https" || !whatsapp_link {
    return Err("Only WhatsApp Web links can be opened".into());
  }
  app
    .opener()
    .open_url(parsed.as_str(), None::<&str>)
    .map_err(|error| format!("Could not open the external link: {error}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WallpaperThemeResult {
  signature: String,
  data_url: Option<String>,
  solid_color: Option<String>,
  unchanged: bool,
}

struct WallpaperSource {
  signature: String,
  path: Option<PathBuf>,
  solid_color: Option<String>,
}

const MAX_WALLPAPER_BYTES: u64 = 50 * 1024 * 1024;

fn wallpaper_image_mime(bytes: &[u8], path: &Path) -> &'static str {
  if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) { return "image/jpeg"; }
  if bytes.starts_with(&[0x89, b'P', b'N', b'G']) { return "image/png"; }
  if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" { return "image/webp"; }
  if bytes.starts_with(b"GIF8") { return "image/gif"; }
  if bytes.starts_with(b"BM") { return "image/bmp"; }
  match path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
    "png" => "image/png",
    "webp" => "image/webp",
    "gif" => "image/gif",
    "bmp" => "image/bmp",
    _ => "image/jpeg",
  }
}

fn wallpaper_file_signature(path: &Path) -> String {
  let metadata = std::fs::metadata(path).ok();
  let len = metadata.as_ref().map(|value| value.len()).unwrap_or(0);
  let modified = metadata
    .and_then(|value| value.modified().ok())
    .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
    .map(|value| value.as_nanos())
    .unwrap_or(0);
  format!("image:{}:{len}:{modified}", path.to_string_lossy())
}

#[cfg(target_os = "windows")]
fn parse_wallpaper_solid_color(value: &str) -> Option<String> {
  let channels: Vec<u8> = value
    .split_whitespace()
    .filter_map(|part| part.parse::<u16>().ok())
    .filter(|channel| *channel <= 255)
    .map(|channel| channel as u8)
    .collect();
  if channels.len() != 3 { return None; }
  Some(format!("#{:02x}{:02x}{:02x}", channels[0], channels[1], channels[2]))
}

#[cfg(target_os = "windows")]
fn read_registry_string(subkey: &str, value: &str) -> Option<String> {
  use windows::core::PCWSTR;
  use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
  let subkey: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
  let value: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
  let mut size: u32 = 0;
  let status = unsafe {
    RegGetValueW(
      HKEY_CURRENT_USER,
      PCWSTR::from_raw(subkey.as_ptr()),
      PCWSTR::from_raw(value.as_ptr()),
      RRF_RT_REG_SZ,
      None,
      None,
      Some(&mut size),
    )
  };
  if status.0 != 0 || size == 0 { return None; }
  let mut buffer = vec![0u16; (size as usize + 1) / 2];
  let mut read_size = (buffer.len() * 2) as u32;
  let status = unsafe {
    RegGetValueW(
      HKEY_CURRENT_USER,
      PCWSTR::from_raw(subkey.as_ptr()),
      PCWSTR::from_raw(value.as_ptr()),
      RRF_RT_REG_SZ,
      None,
      Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
      Some(&mut read_size),
    )
  };
  if status.0 != 0 { return None; }
  let length = buffer.iter().position(|character| *character == 0).unwrap_or(buffer.len());
  let text = String::from_utf16_lossy(&buffer[..length]);
  let trimmed = text.trim();
  (!trimmed.is_empty()).then(|| trimmed.to_string())
}

#[cfg(target_os = "windows")]
fn wallpaper_source() -> Option<WallpaperSource> {
  let candidate = std::env::var_os("PURCHASE_SALE_WALLPAPER")
    .map(PathBuf::from)
    .or_else(|| std::env::var_os("APPDATA").map(|appdata| PathBuf::from(appdata).join("Microsoft/Windows/Themes/TranscodedWallpaper")))
    .filter(|path| path.is_file())
    .or_else(|| read_registry_string("Control Panel\\Desktop", "WallPaper").map(PathBuf::from).filter(|path| path.is_file()));

  if let Some(path) = candidate {
    return Some(WallpaperSource {
      signature: wallpaper_file_signature(&path),
      path: Some(path),
      solid_color: None,
    });
  }

  let solid_color = read_registry_string("Control Panel\\Colors", "Background")
    .and_then(|value| parse_wallpaper_solid_color(&value));
  if let Some(color) = solid_color {
    return Some(WallpaperSource {
      signature: format!("solid:{color}"),
      path: None,
      solid_color: Some(color),
    });
  }

  None
}

#[cfg(not(target_os = "windows"))]
fn wallpaper_source() -> Option<WallpaperSource> {
  std::env::var_os("PURCHASE_SALE_WALLPAPER")
    .map(PathBuf::from)
    .filter(|path| path.is_file())
    .map(|path| WallpaperSource {
      signature: wallpaper_file_signature(&path),
      path: Some(path),
      solid_color: None,
    })
}

#[tauri::command(rename = "theme:wallpaper")]
fn theme_wallpaper(known_signature: Option<String>) -> WallpaperThemeResult {
  let Some(source) = wallpaper_source() else {
    let unchanged = known_signature.as_deref().unwrap_or("").is_empty();
    return WallpaperThemeResult {
      signature: String::new(),
      data_url: None,
      solid_color: None,
      unchanged,
    };
  };
  if known_signature.as_deref() == Some(source.signature.as_str()) {
    return WallpaperThemeResult {
      signature: source.signature,
      data_url: None,
      solid_color: None,
      unchanged: true,
    };
  }
  if let Some(path) = source.path.as_deref() {
    if let Ok(metadata) = std::fs::metadata(path) {
      if metadata.len() <= MAX_WALLPAPER_BYTES {
        if let Ok(bytes) = std::fs::read(path) {
          let mime = wallpaper_image_mime(&bytes, path);
          return WallpaperThemeResult {
            signature: source.signature,
            data_url: Some(format!("data:{mime};base64,{}", BASE64.encode(&bytes))),
            solid_color: None,
            unchanged: false,
          };
        }
      }
    }
  }
  WallpaperThemeResult {
    signature: source.signature,
    data_url: None,
    solid_color: source.solid_color,
    unchanged: false,
  }
}

#[tauri::command(rename = "app:menu-action")]
fn app_menu_action(action: String, app: tauri::AppHandle) -> Result<(), String> {
  let window = app.get_webview_window("main").ok_or("Application window is unavailable")?;
  let script = match action.as_str() {
    "reload" | "forceReload" => "location.reload()",
    "devTools" => {
      #[cfg(debug_assertions)]
      { window.open_devtools(); return Ok(()); }
      #[cfg(not(debug_assertions))]
      { return Err("Developer tools are disabled in packaged builds".into()); }
    },
    "zoomIn" | "zoomOut" | "resetZoom" => {
      let current = APP_ZOOM_PERCENT.load(Ordering::Relaxed);
      let next = match action.as_str() {
        "zoomIn" => (current + 10).min(300),
        "zoomOut" => current.saturating_sub(10).max(25),
        _ => 100,
      };
      APP_ZOOM_PERCENT.store(next, Ordering::Relaxed);
      // Use the webview's native zoom so the layout viewport (and 100vh shells)
      // rescales with the content instead of shrinking into the top-left corner.
      window.set_zoom(next as f64 / 100.0).map_err(|e| e.to_string())?;
      return Ok(());
    }
    "minimize" => return window.minimize().map_err(|e| e.to_string()),
    "close" => return window.close().map_err(|e| e.to_string()),
    "fullscreen" => "document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()",
    "undo" => "document.execCommand('undo')", "redo" => "document.execCommand('redo')",
    "cut" => "document.execCommand('cut')", "copy" => "document.execCommand('copy')",
    "paste" => "document.execCommand('paste')", "selectAll" => "document.execCommand('selectAll')",
    _ => return Err("Unsupported application menu action".into()),
  };
  window.eval(script).map_err(|e| e.to_string())
}

fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64 }
fn local_mac() -> String {
  let mut candidates = Vec::new();
  let Ok(entries) = std::fs::read_dir("/sys/class/net") else { return String::new(); };
  for entry in entries.flatten() {
    let name = entry.file_name().to_string_lossy().to_string();
    if name == "lo" { continue; }
    let Ok(value) = std::fs::read_to_string(entry.path().join("address")) else { continue; };
    let mac = value.trim().to_ascii_uppercase();
    if mac.len() != 17 || mac == "00:00:00:00:00:00" { continue; }
    let virtual_interface = ["virtual", "vbox", "vmware", "docker", "loopback", "bluetooth", "vpn", "tunnel", "wsl"]
      .iter()
      .any(|marker| name.to_ascii_lowercase().contains(marker));
    let physical_interface = ["ethernet", "wi-fi", "wifi", "wlan", "en", "eth"]
      .iter()
      .any(|marker| name.to_ascii_lowercase().contains(marker));
    candidates.push((!virtual_interface, physical_interface, mac));
  }
  candidates.sort_by_key(|(preferred, physical, _)| (*preferred, *physical));
  candidates.pop().map(|(_, _, mac)| mac).unwrap_or_default()
}
fn hash_password(password: &str) -> String {
  let mut salt = [0u8; 16]; rand::thread_rng().fill_bytes(&mut salt);
  let mut output = [0u8; 32]; pbkdf2_hmac::<Sha256>(password.as_bytes(), &salt, 600_000, &mut output);
  format!("pbkdf2$600000${}${}", BASE64.encode(salt), BASE64.encode(output))
}
fn verify_password(password: &str, stored: &str) -> bool {
  if let Some(rest) = stored.strip_prefix("pbkdf2$") {
    let parts: Vec<_> = rest.split('$').collect(); if parts.len()!=3 { return false; }
    let work = match parts[0].parse::<u32>() { Ok(v) if (1..=2_000_000).contains(&v) => v, _ => return false };
    let salt = match BASE64.decode(parts[1]) { Ok(v) if v.len()>=16 => v, _ => return false };
    let expected = match BASE64.decode(parts[2]) { Ok(v) if v.len()==32 => v, _ => return false };
    let mut actual=[0u8;32]; pbkdf2_hmac::<Sha256>(password.as_bytes(), &salt, work, &mut actual);
    return actual.iter().zip(expected.iter()).fold(0u8, |acc,(a,b)| acc | (a^b)) == 0;
  }
  if stored.len()!=64 || !stored.bytes().all(|b| b.is_ascii_hexdigit()) { return false; }
  let digest = sha2::Sha256::digest(password.as_bytes());
  let actual = hex::encode(digest);
  actual.eq_ignore_ascii_case(stored)
}

#[tauri::command(rename = "auth:login")]
async fn auth_login(value: serde_json::Value, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<OfficeSession, String> {
  let username=value.get("username").and_then(|v|v.as_str()).unwrap_or("").trim().to_owned();
  let password=value.get("password").and_then(|v|v.as_str()).unwrap_or("").to_owned();
  if username.is_empty() { return Err("User name or password is incorrect".into()); }
  let db=db.0.clone();
  let state=state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
  let now=now_ms(); let mut data=state.lock().map_err(|e|e.to_string())?;
  if !cfg!(debug_assertions) {
    if let Some((_,until))=data.login_failures.get(&username) { if *until>now { return Err("Too many sign-in attempts. Wait 5 minutes and try again.".into()); } }
  }
  let conn=db.lock().map_err(|e|e.to_string())?;
  let user=conn.query_row("SELECT username,password_hash,permissions,is_admin,mac_address FROM users WHERE username=?1", [&username], |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,i64>(3)?,r.get::<_,String>(4)?))).optional().map_err(|e|e.to_string())?;
  let Some((username, stored, permissions, admin, mac))=user else { if !cfg!(debug_assertions) { bump_login_failure(&mut data, &username, now); } return Err("User name or password is incorrect".into()); };
  if !verify_password(&password,&stored) { if !cfg!(debug_assertions) { bump_login_failure(&mut data,&username,now); } return Err("User name or password is incorrect".into()); }
  if !mac.is_empty() && local_mac().replace(':',"").to_ascii_uppercase()!=mac.replace(':',"").to_ascii_uppercase() { return Err("This account can only sign in from its registered MAC address on the office LAN".into()); }
  data.login_failures.remove(&username);
  let session=OfficeSession { username:username.clone(), permissions:normalize_permissions(permissions), is_administrator:admin!=0 };
  conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'LOGIN',?1)",[&username]).map_err(|e|e.to_string())?;
  data.session=Some(session.clone()); Ok(session)
  }).await.map_err(|error| format!("Could not complete sign-in: {error}"))?
}
fn bump_login_failure(data:&mut AuthData,key:&str,now:u64) { let entry=data.login_failures.entry(key.into()).or_insert((0,0)); entry.0+=1; if entry.0>=5 { entry.1=now+300_000; } }

#[tauri::command(rename = "auth:logout")]
fn auth_logout(app: tauri::AppHandle, db: tauri::State<'_, OfficeDb>, state: tauri::State<'_, AuthState>) -> Result<(),String> {
  let mut data=state.0.lock().map_err(|e|e.to_string())?;
  if let Some(session)=data.session.take() { let conn=db.0.lock().map_err(|e|e.to_string())?; conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,'LOGOUT',?1)",[&session.username]).map_err(|e|e.to_string())?; data.admin_unlocks.remove(&session.username); data.admin_failures.remove(&session.username); }
  let _ = app.emit("auth:session-expired", ());
  Ok(())
}

#[tauri::command(rename = "security:unlock")]
async fn security_unlock_admin_tools(password:String, db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<serde_json::Value,String>{
  let db=db.0.clone();
  let state=state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
  let mut data=state.lock().map_err(|e|e.to_string())?; let session=data.session.clone().ok_or("Please sign in to continue")?; if !session.is_administrator{return Err("Only an administrator can perform this action".into());}
  let now=now_ms(); if let Some((_,until))=data.admin_failures.get(&session.username){if *until>now{return Err("Too many incorrect admin-tools passwords. Wait 5 minutes and try again.".into());}}
  let conn=db.lock().map_err(|e|e.to_string())?; let stored:String=conn.query_row("SELECT admin_tools_password_hash FROM app_security WHERE id=1",[],|r|r.get(0)).map_err(|e|e.to_string())?;
  if stored.is_empty() || !verify_password(&password,&stored){let entry=data.admin_failures.entry(session.username.clone()).or_insert((0,0));entry.0+=1;if entry.0>=5{entry.1=now+300_000;}return Err(if entry.1>now{"Too many incorrect admin-tools passwords. Wait 5 minutes and try again."}else{"Admin-tools password is incorrect"}.into());}
  data.admin_failures.remove(&session.username); let expires=now+600_000; data.admin_unlocks.insert(session.username,expires); Ok(serde_json::json!({"expiresAt":expires}))
  }).await.map_err(|error|format!("Could not verify admin-tools password: {error}"))?
}

#[tauri::command(rename = "security:lock-admin-tools")]
fn security_lock_admin_tools(state:tauri::State<'_,AuthState>)->Result<(),String>{
  let mut data=state.0.lock().map_err(|e|e.to_string())?;
  let username=data.session.as_ref().ok_or("Please sign in to continue")?.username.clone();
  let is_administrator=data.session.as_ref().is_some_and(|session|session.is_administrator);
  if !is_administrator{return Err("Only an administrator can perform this action".into());}
  data.admin_unlocks.remove(&username);
  Ok(())
}

#[tauri::command(rename = "security:configure-admin-tools-password")]
fn security_configure_admin_tools_password(value:serde_json::Value,db:tauri::State<'_,OfficeDb>,state:tauri::State<'_,AuthState>)->Result<(),String>{
  let data=state.0.lock().map_err(|e|e.to_string())?;let session=data.session.as_ref().ok_or("Please sign in to continue")?;if !session.is_administrator{return Err("Only an administrator can perform this action".into());}
  let current=value.get("currentPassword").and_then(|v|v.as_str()).unwrap_or("");let new=value.get("newPassword").and_then(|v|v.as_str()).unwrap_or("");if new.chars().count()<12{return Err("Admin-tools password must be at least 12 characters".into());}
  let conn=db.0.lock().map_err(|e|e.to_string())?;let stored:String=conn.query_row("SELECT admin_tools_password_hash FROM app_security WHERE id=1",[],|r|r.get(0)).map_err(|e|e.to_string())?;if !stored.is_empty()&&!verify_password(current,&stored){return Err("Current admin-tools password is incorrect".into());}
  let mut st=conn.prepare("SELECT password_hash FROM users").map_err(|e|e.to_string())?;let hashes=st.query_map([],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;if hashes.iter().any(|hash|verify_password(new,hash)){return Err("Choose an admin-tools password that is different from every user sign-in password".into());}
  conn.execute("UPDATE app_security SET admin_tools_password_hash=?1 WHERE id=1",[hash_password(new)]).map_err(|e|e.to_string())?;conn.execute("INSERT INTO audit_events(event_time,username,action,details) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),?1,?2,'Admin-only pages')",rusqlite::params![session.username,if stored.is_empty(){"ADMIN_TOOLS_PASSWORD_SET"}else{"ADMIN_TOOLS_PASSWORD_UPDATE"}]).map_err(|e|e.to_string())?;drop(data);let mut data=state.0.lock().map_err(|e|e.to_string())?;data.admin_unlocks.clear();data.admin_failures.clear();Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_sharekit::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
    .setup(|app| {
      attach_main_window_download_handler(app)?;
      let path = db_path(app)?;
      migrate_legacy_electron_data(app, &path)?;
      clear_legacy_auto_login_credentials(app.handle());
      let connection = open_app_database(&path)?;
      app.manage(OfficeDb(Arc::new(Mutex::new(connection))));
      app.manage(AuthState::default());
      app.manage(RemoteAuthState::default());
      app.manage(OfficeRpcEventState::default());
      app.manage(OfficeServerState::default());
      if app.autolaunch().is_enabled().unwrap_or(false) {
        if let Err(error) = start_office_server_impl(app.handle(), &app.state::<OfficeDb>(), &app.state::<OfficeServerState>(), &app.state::<OfficeRpcEventState>()) {
          log::error!("Could not start shared-office server at login: {error}");
        }
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![connection_get, connection_configure_remote, connection_use_local, connection_invoke_remote, sync_status, sync_broadcast, server_start, server_stop, server_status, server_get_autostart, server_set_autostart, server_allow_firewall, auth_status, auth_download_bootstrap_request, auth_authorize_bootstrap, auth_setup, auth_login, auth_logout, security_unlock_admin_tools, security_lock_admin_tools, security_configure_admin_tools_password, app_quit, app_can_open_dev_tools, app_open_external_url, app_menu_action, theme_wallpaper, presets_list, presets_save, presets_remove, audit_list, audit_dependencies, stock_locations, stock_quantity, stock_movements, stock_openings, items_attributes, items_categories, items_brand_usage, users_list, users_save, users_remove, devices_list, devices_create, devices_revoke, device_import_credential, dashboard_get, dashboard_preferences_get, dashboard_preferences_save, company_get, company_logo, accounts_list, items_list, challans_list, challans_post, challans_update, challans_remove, cheques_list, cheques_save, cheques_remove, vouchers_list, vouchers_save, vouchers_remove, database_backup_directory, database_backup, database_choose_backup_directory, database_export, database_open_backups, database_restore, database_verify, ids_next, company_save, company_path_for_file, reports_run, reports_export_pdf, reports_export_csv, reports_export_excel, locations_save, locations_remove, stock_add_opening, stock_update_opening, stock_remove_opening, stock_transfer, stock_transfer_update, stock_transfer_remove, accounts_save, accounts_remove, items_save_category, items_add_attribute, items_rename_brand, items_delete_brand, items_rename_category, items_delete_category, items_rename_unit, items_delete_unit, items_save, items_remove, pending_goods_list_command, pending_goods_save, pending_goods_remove])
    .run({
      let mut context = tauri::generate_context!();
      if let Some(main_window) = context.config_mut().app.windows.iter_mut().find(|window| window.label == "main") {
        main_window.create = false;
      }
      context
    })
    .expect("error while building tauri application");
}
