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
import { describe, expect, it } from 'vitest';
import { type DelegatedSnapshotResponse, toFastSyncSnapshot } from '../src/v1/FastSyncClient.js';

describe('toFastSyncSnapshot', () => {
  const baseResponse: DelegatedSnapshotResponse = {
    kind: 'delegated_dust_local_state:0000',
    blockHeight: 412345,
    appliedLedgerEventId: 999,
    protocolVersion: 1,
    ledgerVersion: '8.0.3',
    schemaVersion: 1,
    bytes: '00010203',
    byteHash: 'aa',
    createdAt: 1700000000,
  };

  it('decodes hex bytes (no 0x prefix) and projects cursor + version to bigint', () => {
    const snap = toFastSyncSnapshot(baseResponse);

    expect(snap.dustLocalState).toEqual(Uint8Array.from([0x00, 0x01, 0x02, 0x03]));
    expect(snap.appliedIndex).toEqual(999n);
    expect(snap.protocolVersion).toEqual(1n);
  });

  it('strips 0x prefix when present', () => {
    const snap = toFastSyncSnapshot({ ...baseResponse, bytes: '0xdeadbeef' });

    expect(snap.dustLocalState).toEqual(Uint8Array.from([0xde, 0xad, 0xbe, 0xef]));
  });

  it('drops server-only observability fields (kind, byteHash, createdAt, blockHeight, ledgerVersion, schemaVersion)', () => {
    const snap = toFastSyncSnapshot(baseResponse);

    // Wallet snapshot surface is exactly three fields; nothing leaks through.
    expect(Object.keys(snap).sort()).toEqual(['appliedIndex', 'dustLocalState', 'protocolVersion']);
  });

  it('handles empty bytes (zero-length local state)', () => {
    const snap = toFastSyncSnapshot({ ...baseResponse, bytes: '' });

    expect(snap.dustLocalState).toEqual(new Uint8Array(0));
  });
});
