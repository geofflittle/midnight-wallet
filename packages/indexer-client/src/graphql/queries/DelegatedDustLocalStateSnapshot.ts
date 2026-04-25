// This file is part of MIDNIGHT-WALLET-SDK.
// Copyright (C) Midnight Foundation
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
import { Query } from '../../effect/index.js';
import { gql } from '../generated/index.js';

/**
 * Fetches the latest delegated `DustLocalState` wallet snapshot for the given owner public key.
 *
 * Returns `null` if the indexer has not yet written a snapshot for this owner — wallets register-from-empty in that
 * case. Server has already verified `byteHash == sha256(bytes)`; clients may re-verify for defense in depth.
 *
 * `bytes` is hex-encoded; decode and feed straight into the matching ledger materializer (e.g.
 * `DustLocalState.deserialize`). `appliedLedgerEventId` is the resume cursor — start the live subscription at
 * `appliedLedgerEventId + 1`.
 */
export const DelegatedDustLocalStateSnapshot = Query.make(
  'DelegatedDustLocalStateSnapshot',
  gql(`
    query DelegatedDustLocalStateSnapshot($ownerPublicKey: HexEncoded!) {
      delegatedDustLocalStateSnapshot(ownerPublicKey: $ownerPublicKey) {
        kind
        blockHeight
        appliedLedgerEventId
        protocolVersion
        ledgerVersion
        schemaVersion
        bytes
        byteHash
        createdAt
      }
    }
  `),
);
