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
import { DustLocalState, DustSecretKey, LedgerParameters } from '@midnight-ntwrk/ledger-v8';
import { describe, expect, it } from 'vitest';
import { type FastSyncSnapshot, loadCoreWalletFromSnapshot } from '../src/v1/FastSync.js';

const SEED = '0000000000000000000000000000000000000000000000000000000000000001';
const NETWORK = 'undeployed' as const;

describe('FastSync', () => {
  it('round-trip: load empty snapshot preserves bytes and cursor', () => {
    const secretKey = DustSecretKey.fromSeed(Uint8Array.from(Buffer.from(SEED, 'hex')));
    const dustParameters = LedgerParameters.initialParameters().dust;
    const original = new DustLocalState(dustParameters);
    const bytes = original.serialize();

    const snapshot: FastSyncSnapshot = {
      dustLocalState: bytes,
      appliedIndex: 42n,
      protocolVersion: 1n,
    };

    const wallet = loadCoreWalletFromSnapshot(secretKey, snapshot, NETWORK);

    // Deserialized state round-trips to the same bytes.
    expect(wallet.state.serialize()).toEqual(bytes);

    // Sync cursor preserved on the restored wallet.
    expect(wallet.progress.appliedIndex).toEqual(42n);
    expect(wallet.progress.highestIndex).toEqual(42n);

    // Fresh wallets start with empty pending dust and our public key.
    expect(wallet.pendingDust).toEqual([]);
    expect(wallet.publicKey.publicKey).toEqual(secretKey.publicKey);
    expect(wallet.networkId).toEqual(NETWORK);
  });
});
