# Local Agent Wallet review

Use a clean Chrome profile and a development build of the browser wallet on **Testnet**. Open a confirmed owner account on Home and select the robot next to the globe. Use only disposable accounts and synthetic data. This is a protocol and UX review for maintainers. The feature has no production entry point.

The registry and payment flows exercise SDK transactions offline. The companion does not accept a wallet key or a seed. The review generates throwaway credentials and expired transactions. It cannot mint a real ID, broadcast a payment, pay a real merchant or keep a real account unlocked. The separate **Create a real Testnet account** link navigates to the existing wallet flow, which has its own confirmation. The registry link opens Concordium's dashboard. A simulated token has no public record.

## Try it locally

Install the repository dependencies as described in the root README. Use Node 22.16 or newer with SQLite support for the companion. From the browser-wallet package run `yarn build:dev`, load the unpacked development build in Chrome and copy its extension ID from `chrome://extensions`. Run the following commands inside `packages/browser-wallet/agent-companion`.

### Linux and macOS

Use a trusted Node installation on the PATH inherited by Chrome. On Linux with Google Chrome run the following. For Chromium replace `google-chrome` with `chromium`. On macOS with Google Chrome use `$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts`.

```sh
HOSTS="$HOME/.config/google-chrome/NativeMessagingHosts"
mkdir -p "$HOSTS"
chmod 700 ./local.cjs
node local.cjs manifest YOUR_EXTENSION_ID > "$HOSTS/com.concordium.agent_review.json"
node local.cjs start
```

### Windows

The launcher source assumes the official Node installation in `C:\Program Files\nodejs`. Build it with Go next to the script. Keep both in a private directory. Use PowerShell under your own account. The key below is specific to this review host. Check for an existing installation first.

```powershell
go build -o native.exe native_windows.go
$manifest = Join-Path $PWD 'com.concordium.agent_review.json'
$body = node local.cjs manifest YOUR_EXTENSION_ID
if ($LASTEXITCODE -ne 0) { throw 'Check the extension ID' }
[IO.File]::WriteAllText($manifest, ($body -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
$reg = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.concordium.agent_review'
New-Item -Path $reg -Value $manifest
node local.cjs start
```

### Pair and review

1. Keep the service terminal open. In the wallet, review the public URL or omit metadata. Only use a public URL you control. You may pin the SHA-256 of the exact hosted bytes. The simulation does not contact that URL. Confirm sponsored registration, then review a separate payer. Existing accounts always require manual review. A disposable simulated payer is required for automatic review.
2. Configure a trusted local stdio MCP client. The wallet copy button supplies setup instructions. Enter the single-use code from the service terminal only in the wallet within five minutes. Check that the client DID printed there matches the wallet before granting access. The code must never enter a prompt. Pairing requests Chrome's optional native messaging permission.
3. Set separate per-payment, UTC day, lifetime and count limits. Zero blocks spending. Select manual approval or allow automatic sessions. Review merchant scope. Add simulated funds separately for each asset. For automatic mode, activate **While you’re away** with finite per-asset spending caps. “Until revoked” removes the time cutoff only.
4. Use **Try a payment** or ask the client to propose one. Refresh the wallet inbox to review a pending payment. A proposal expires after two minutes. Try declining, retrying and cancelling. **Pause and stop signing** stops the companion grant. Starting it again needs review. Revoke disconnects it. To pair again stop the local service and restart it.
5. Ctrl+C stops the companion independently of the browser. Closing the popup or Chrome leaves an already authorized session running until its limits or deadline. Restart pauses the grant, invalidates the control credential and discards automatic authority. Use a new code and reauthorize. A hard crash can leave a Unix socket file. Verify the old process is gone before removing a stale socket. Never delete the journal to clear a pending payment.

Example client configuration, with absolute paths adjusted for the installation

```json
{
  "mcpServers": {
    "concordium-review": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/agent-companion/local.cjs", "mcp"]
    }
  }
}
```

The client can call `propose_payment` with `{"order":"demo-1","origin":"https://shop.example","asset":"CCD","amount":"1250000"}`. Use atomic decimal strings. CCD has six decimals and the DEMO PLT has two. Reuse the same order ID on retry. Use the returned ID for `payment_status` and `cancel_proposal`. No generic sign, transfer, URL fetch, policy change or approval tool is exposed. Hosted chats cannot reach local stdio directly. No public server, tunnel, Agent OS service or account is required.

## What to review

- The development dialog builds a sponsor-first registration envelope, validates the sponsor signature and transaction intent, signs with an ephemeral fixture owner and decodes synthetic registration events. Binding verifies a separate payer signature and builds the owner's update. The local client DID identifies the MCP client. It does not prove ownership of a live CIS-8004 token.
- The separate registry preflight functions are for integration tests and maintainer review. They require trusted network, module and sponsor pins. The dialog never invokes the network path. Registration must always be sponsored. For binding prefer sponsorship, then separately show the owner the exact update and estimated fee for explicit approval before any paid submission.
- Chrome and MCP interact with one serialized service through a private Unix socket or Windows named pipe. The manifest permits one extension ID. The wallet session credential stays in trusted Chrome session storage. The agent proves possession of a local Ed25519 key with a fresh challenge. Multiple clients under the same OS user share this identity. This is **not** isolation from malicious software under the same OS account. Use only a trusted development machine.
- SQLite under `~/.concordium-agent-review` stores simulated orders, account references, policies and counters. The local client credential is stored there separately. This is sensitive test data. A debit is reserved before an isolated child builds the simulated transfer. A lost result leaves a hold, and closing that hold retains the debit. Policy edits, restarts and reconnects preserve lifetime consumption. The journal fails closed at 5,000 orders. Stop the service and remove the native host registration and private test directory when decommissioning a disposable test profile.
- Run `node verify.cjs` and `node transport.cjs`. The latter launches subprocesses for the two protocols, exercises both transfer builders and checks restart behavior. Repository CI on Node 18 uses an in-memory journal for the transport test only. Run with Node 22.16+ for SQLite. The wallet Jest suite also checks the registry, address and decimal vectors.

## Before live use

Maintainers should verify the pinned deployment, nonce encoding and sponsor policy on the intended network. Require a fresh finalized receipt, exact owner, token, initial payer, binding nonce and final payer readback before authorizing spending. Confirm the owner-paid binding fallback independently. Validate the hosted card hash against the raw response before anchoring it. The [Concordium Agent Card guide](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html) describes hosting and verification.

Real signing requires an audited key boundary, OS access controls, authenticated and packaged hosts, separate client grants, recovery and an explicit lock-all path even when Chrome has lost its session. Enforce genuine payer creation and sole control from trusted account state. Replace synthetic quotes and balances with verified merchant terms, authenticated payee, trusted network and asset metadata, expiry, fees and settlement reconciliation. Test retries, ambiguous submissions, crash recovery, concurrent writers and rollback. Do not enable unattended real funds based on these simulations alone.
