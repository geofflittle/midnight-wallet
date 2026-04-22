// This file is part of MIDNIGHT-WALLET-SDK.
// Copyright (C) Midnight Foundation
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// You may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// End-to-end smoke for `DustWallet.startWithFastSync` against a live
// fast-sync api-server. Skipped unless `FAST_SYNC_API_URL`, `DUST_SK_HEX`,
// and `OWNER_HEX` are all provided in the env.
//
// Example:
//   FAST_SYNC_API_URL=http://localhost:3000 \
//   DUST_SK_HEX=<64-hex-chars> \
//   OWNER_HEX=<64-hex-chars> \
//   INDEXER_HTTP_URL=https://indexer.preview.midnight.network/api/v3/graphql \
//   INDEXER_WS_URL=wss://indexer.preview.midnight.network/api/v3/graphql/ws \
//   NETWORK_ID=preview \
//   node ../../node_modules/vitest/vitest.mjs run test/FastSyncIntegration.test.ts
//
// The api-server is expected to have a persisted delegated-snapshot for
// `OWNER_HEX` — i.e. `/tmp/midnight-fastsync-state.bin` hydrated against
// preview for that owner. See `crates/api-smoke/` for how to produce one.

import { DustSecretKey, LedgerParameters } from '@midnight-ntwrk/ledger-v8';
import { describe, expect, it } from 'vitest';
import { DustWallet } from '../src/DustWallet.js';
import type { FastSyncSnapshot } from '../src/v1/FastSync.js';
import type { DefaultV1Configuration } from '../src/v1/V1Builder.js';
import type { DefaultSyncConfiguration } from '../src/v1/Sync.js';
import {
  InMemoryTransactionHistoryStorage,
  type NetworkId as AbstractionsNetworkId,
} from '@midnight-ntwrk/wallet-sdk-abstractions';
import { WalletEntrySchema, mergeWalletEntries } from '@midnight-ntwrk/wallet-sdk-facade';

const {
  FAST_SYNC_API_URL,
  DUST_SK_HEX,
  OWNER_HEX,
  INDEXER_HTTP_URL = 'https://indexer.preview.midnight.network/api/v3/graphql',
  INDEXER_WS_URL = 'wss://indexer.preview.midnight.network/api/v3/graphql/ws',
  NETWORK_ID = 'preview',
} = process.env;

const envReady = !!(FAST_SYNC_API_URL && DUST_SK_HEX && OWNER_HEX);
const d = envReady ? describe : describe.skip;

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from(Buffer.from(hex.startsWith('0x') ? hex.slice(2) : hex, 'hex'));

const b64ToBytes = (b64: string): Uint8Array => Uint8Array.from(Buffer.from(b64, 'base64'));

type ApiResponse = {
  snapshot_block: number;
  chain_head: number;
  snapshot_hash_hex: string;
  snapshot_bytes_b64: string;
  applied_index: number;
  protocol_version: number;
  events: unknown[];
  tail_events: unknown[];
};

d('FastSync integration — DustWallet vs oracle', () => {
  it('startWithFastSync reaches synced state and returns non-zero balance', async () => {
    const url = `${FAST_SYNC_API_URL!.replace(/\/$/, '')}/v1/fast-sync?kind=delegated-snapshot&owner=${OWNER_HEX!}`;
    const resp = await fetch(url);
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as ApiResponse;

    // Delegated snapshot emits no pre-snapshot events; tail is optional.
    expect(body.events).toEqual([]);
    expect(typeof body.applied_index).toBe('number');

    const snapshot: FastSyncSnapshot = {
      dustLocalState: b64ToBytes(body.snapshot_bytes_b64),
      appliedIndex: BigInt(body.applied_index),
      protocolVersion: BigInt(body.protocol_version),
    };

    const secretKey = DustSecretKey.fromSeed(hexToBytes(DUST_SK_HEX!));

    const config: DefaultV1Configuration & DefaultSyncConfiguration = {
      networkId: NETWORK_ID as AbstractionsNetworkId.NetworkId,
      costParameters: { feeBlocksMargin: 5 },
      indexerClientConnection: {
        indexerHttpUrl: INDEXER_HTTP_URL,
        indexerWsUrl: INDEXER_WS_URL,
      },
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
    };

    const wallet = DustWallet(config).startWithFastSync(secretKey, snapshot);
    await wallet.start(secretKey);
    try {
      const synced = await wallet.waitForSyncedState(5n);
      const balance = synced.balance(new Date());
      const available = synced.availableCoins;

      // Oracle from memory project_replay_per_wallet_only_broken.md:
      // 4.75e18 / 24 utxos on preview. Allow slop: balance non-zero,
      // utxo count > 0. Tight match can be asserted once oracle is
      // re-verified at current chain head.
      expect(balance).toBeGreaterThan(0n);
      expect(available.length).toBeGreaterThan(0);

      // eslint-disable-next-line no-console
      console.log(
        `fast-sync synced @ applied=${snapshot.appliedIndex} head=${body.chain_head} ` +
          `balance=${balance} utxos=${available.length} snap=${body.snapshot_bytes_b64.length} bytes`,
      );
    } finally {
      await wallet.stop();
    }
  }, 120_000);
});
