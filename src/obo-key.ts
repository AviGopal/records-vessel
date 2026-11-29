// SPDX-License-Identifier: MIT
export const oboKeyOf = (tokenDigest: string, node: string, shape: string): string => `obo:${tokenDigest}:${node}:${shape}`
