/*
 * Linkumori — src/shared/IP-Ranger.js
 * Copyright (c) 2025–2027 Subham Mahesh
 * License-Identifier: Logical-Short-License
 *
 * Licensed under the Logical Short License (the "License");
 * you may not use this file except in compliance with the License.
 * The License is in the file LICENSE at the root of this project.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
 * implied. See the License for the specific language governing
 * permissions and limitations under the License.
 *
 * IP address parsing and range checks. An address is kept as its bit
 * string (32 characters for IPv4, 128 for IPv6), which makes prefix
 * tests plain string comparisons.
 *
 *   IpTools.valid('192.168.0.1')                 → true
 *   IpTools.parse('::ffff:10.0.0.1').inPrivateRange() → true
 *   IpTools.cidr('10.0.0.0/8').has('10.1.2.3')   → true
 *   IpTools.interval('10.0.0.1-10.0.0.9').size() → 9n
 */

const V4 = 'ipv4';
const V6 = 'ipv6';
const widthOf = kind => (kind === V4 ? 32 : 128);
const kindOfVersion = version => (version === 4 ? V4 : V6);
const MAPPED_V4_PREFIX = '0'.repeat(80) + '1'.repeat(16);
const ones = count => '1'.repeat(count);
const zeros = count => '0'.repeat(count);
const bitsOfInteger = (value, width) => value.toString(2).padStart(width, '0');

// Reads fixed-width groups of a bit string as numbers.
function groupsOf(bits, size) {
  const values = [];
  for (let at = 0; at < bits.length; at += size) values.push(Number.parseInt(bits.slice(at, at + size), 2));
  return values;
}

function orderBits(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

// The longest run (two or more) of zero groups, first one on a tie.
function longestZeroRun(groups) {
  let best = { from: -1, length: 0 };
  let run = { from: -1, length: 0 };
  groups.forEach((group, index) => {
    if (group !== '0') {
      run = { from: -1, length: 0 };
      return;
    }
    run = run.from === -1 ? { from: index, length: 1 } : { from: run.from, length: run.length + 1 };
    if (run.length > best.length) best = { ...run };
  });
  return best.length >= 2 ? best : null;
}

class IpAddress {
  #bits;
  #kind;
  #zone;

  constructor(bits, kind, extras = {}) {
    this.#bits = bits;
    this.#kind = kind;
    this.#zone = extras.zoneId || null;
  }

  get kind() {
    return this.#kind;
  }
  get ipVersion() {
    return this.#kind === V4 ? 4 : 6;
  }
  get zone() {
    return this.#zone;
  }
  get bits() {
    return this.#bits;
  }

  #dotted() {
    return groupsOf(this.#bits, 8).join('.');
  }

  #colonHex(shorten) {
    const groups = groupsOf(this.#bits, 16).map(value => value.toString(16));
    const gap = shorten ? longestZeroRun(groups) : null;
    const text = gap
      ? groups.slice(0, gap.from).join(':') + '::' + groups.slice(gap.from + gap.length).join(':')
      : groups.join(':');
    return this.#zone ? text + '%' + this.#zone : text;
  }

  toString() {
    return this.#kind === V4 ? this.#dotted() : this.#colonHex(true);
  }

  expanded() {
    return this.#kind === V4 ? this.#dotted() : this.#colonHex(false);
  }

  octets() {
    return groupsOf(this.#bits, 8);
  }

  toJSON() {
    return {
      address: this.toString(),
      type: this.#kind,
      version: this.ipVersion,
      zoneId: this.#zone,
      binary: this.#bits
    };
  }

  // network: "a.b.c.d/n", "start-end", a CidrBlock or IpInterval, or a list of them.
  within(network) {
    if (typeof network === 'string') {
      const block = network.includes('-') ? IpInterval.parse(network) : CidrBlock.parse(network);
      return block.has(this);
    }
    if (network instanceof CidrBlock || network instanceof IpInterval) return network.has(this);
    if (Array.isArray(network)) return network.some(entry => this.within(entry));
    throw new Error('Invalid network specification');
  }

  insideAny(networks) {
    return this.within(networks);
  }

  // The IPv4 address inside a mapped or translated IPv6 address, else null.
  #inner() {
    if (this.#kind !== V6) return null;
    return this.hasMappedV4() || this.hasTranslatedV4() ? this.asV4() : null;
  }

  #check(test, blocks) {
    const inner = this.#inner();
    return inner ? test(inner) : this.within(blocks);
  }

  inPrivateRange() {
    return this.#check(inner => inner.inPrivateRange(), PrivateBlocks.forKind(this.#kind));
  }

  inPublicRange() {
    return !(this.inPrivateRange() || this.inSpecialRange());
  }

  inLoopbackRange() {
    return this.#check(inner => inner.inLoopbackRange(), SpecialBlocks.loopbackBlocks(this.#kind));
  }

  inLinkLocalRange() {
    return this.#check(inner => inner.inLinkLocalRange(), SpecialBlocks.linkLocalBlocks(this.#kind));
  }

  inMulticastRange() {
    return this.#check(inner => inner.inMulticastRange(), SpecialBlocks.multicastBlocks(this.#kind));
  }

  isLimitedBroadcast() {
    const inner = this.#inner();
    if (inner) return inner.isLimitedBroadcast();
    return this.#kind === V4 && this.within('255.255.255.255/32');
  }

  isAllZero() {
    return this.#bits.indexOf('1') === -1;
  }

  inReservedRange() {
    return this.#check(inner => inner.inReservedRange(), SpecialBlocks.reservedBlocks(this.#kind));
  }

  inTransitionRange() {
    return this.within(SpecialBlocks.transitionBlocks(this.#kind));
  }

  inSpecialRange() {
    const checks = ['inLoopbackRange', 'inLinkLocalRange', 'inMulticastRange', 'isLimitedBroadcast', 'inReservedRange'];
    return checks.some(name => this[name]()) || this.isAllZero();
  }

  hasMappedV4() {
    return this.#kind === V6 && this.#bits.startsWith(MAPPED_V4_PREFIX);
  }

  hasTranslatedV4() {
    return this.#kind === V6 && this.within('64:ff9b::/96');
  }

  asV4() {
    if (this.#kind === V4) return this;
    if (!(this.hasMappedV4() || this.hasTranslatedV4())) {
      throw new Error('Cannot convert IPv6 without an embedded IPv4 address to IPv4');
    }
    return new IpAddress(this.#bits.slice(96), V4);
  }

  asV6() {
    return this.#kind === V6 ? this : new IpAddress(MAPPED_V4_PREFIX + this.#bits, V6);
  }

  asBigInt() {
    return BigInt('0b' + this.#bits);
  }

  reversePointer() {
    if (this.#kind === V4) return this.octets().reverse().join('.') + '.in-addr.arpa';
    const nibbles = groupsOf(this.#bits, 4).map(value => value.toString(16));
    return nibbles.reverse().join('.') + '.ip6.arpa';
  }

  shift(steps) {
    const width = widthOf(this.#kind);
    const moved = this.asBigInt() + BigInt(steps);
    if (moved < 0n || moved >= 1n << BigInt(width)) throw new Error('Address arithmetic out of range');
    return new IpAddress(bitsOfInteger(moved, width), this.#kind);
  }

  successor() {
    return this.shift(1);
  }

  predecessor() {
    return this.shift(-1);
  }

  sameAs(other) {
    const peer = other instanceof IpAddress ? other : IpTools.parse(other);
    return this.#kind === peer.#kind && this.#bits === peer.#bits;
  }

  order(other) {
    const peer = other instanceof IpAddress ? other : IpTools.parse(other);
    if (this.#kind !== peer.#kind) return this.#kind === V4 ? -1 : 1;
    return orderBits(this.#bits, peer.#bits);
  }
}

class CidrBlock {
  constructor(origin, prefix) {
    this.origin = origin;
    this.prefix = prefix;
    this.kind = origin.kind;
  }

  // "address/prefix" or, for IPv4, "address/netmask".
  static parse(cidr) {
    const [addressText, prefixText] = Grammar.splitCidr(cidr);
    const address = IpTools.parse(addressText);
    const width = widthOf(address.kind);
    let prefix;
    if (/^\d+$/.test(prefixText)) {
      prefix = Number.parseInt(prefixText, 10);
    } else if (address.kind === V4) {
      prefix = IpTools.prefixOfMask(prefixText);
    } else {
      throw new Error('Netmask notation is only supported for IPv4');
    }
    if (prefix < 0 || prefix > width) throw new Error(`Invalid prefix length: ${prefix}`);
    const originBits = address.bits.slice(0, prefix) + zeros(width - prefix);
    return new CidrBlock(new IpAddress(originBits, address.kind), prefix);
  }

  get #width() {
    return widthOf(this.kind);
  }
  get #version() {
    return this.kind === V4 ? 4 : 6;
  }
  get #fixedBits() {
    return this.origin.bits.slice(0, this.prefix);
  }

  has(address) {
    const candidate = address instanceof IpAddress ? address : IpTools.parse(address);
    return candidate.kind === this.kind && candidate.bits.slice(0, this.prefix) === this.#fixedBits;
  }

  covers(address) {
    return this.has(address);
  }

  base() {
    return this.origin;
  }

  last() {
    return new IpAddress(this.#fixedBits + ones(this.#width - this.prefix), this.kind);
  }

  broadcast() {
    if (this.kind !== V4) throw new Error('Broadcast address only applies to IPv4');
    return this.last();
  }

  mask() {
    return new IpAddress(ones(this.prefix) + zeros(this.#width - this.prefix), this.kind);
  }

  // IPv4 blocks larger than /31 leave out their network and broadcast addresses.
  #trimsEnds() {
    return this.kind === V4 && this.prefix < 31;
  }

  firstHost() {
    return this.#trimsEnds() ? this.origin.successor() : this.origin;
  }

  lastHost() {
    return this.#trimsEnds() ? this.last().predecessor() : this.last();
  }

  size() {
    return 1n << BigInt(this.#width - this.prefix);
  }

  *all() {
    const from = this.origin.asBigInt();
    const total = this.size();
    for (let step = 0n; step < total; step += 1n) yield IpTools.fromInteger(from + step, this.#version);
  }

  *hostAddresses() {
    const until = this.lastHost().asBigInt();
    for (let value = this.firstHost().asBigInt(); value <= until; value += 1n) {
      yield IpTools.fromInteger(value, this.#version);
    }
  }

  *divide(newPrefix) {
    const width = this.#width;
    if (!Number.isInteger(newPrefix) || newPrefix <= this.prefix || newPrefix > width) {
      throw new Error(`New prefix must be between ${this.prefix + 1} and ${width}`);
    }
    const parts = 1n << BigInt(newPrefix - this.prefix);
    const stride = 1n << BigInt(width - newPrefix);
    const from = this.origin.asBigInt();
    for (let part = 0n; part < parts; part += 1n) {
      yield new CidrBlock(IpTools.fromInteger(from + part * stride, this.#version), newPrefix);
    }
  }

  divideAll(newPrefix) {
    if (1n << BigInt(newPrefix - this.prefix) > 65536n) {
      throw new Error('Refusing to materialize more than 65536 subnets; use subnets() to iterate');
    }
    return Array.from(this.divide(newPrefix));
  }

  widen(newPrefix = this.prefix - 1) {
    if (!Number.isInteger(newPrefix) || newPrefix < 0 || newPrefix >= this.prefix) {
      throw new Error(`Supernet prefix must be between 0 and ${this.prefix - 1}`);
    }
    const originBits = this.origin.bits.slice(0, newPrefix) + zeros(this.#width - newPrefix);
    return new CidrBlock(new IpAddress(originBits, this.kind), newPrefix);
  }

  intersects(other) {
    const block = typeof other === 'string' ? CidrBlock.parse(other) : other;
    return block.kind === this.kind && (this.has(block.origin) || block.has(this.origin));
  }

  encloses(other) {
    const block = typeof other === 'string' ? CidrBlock.parse(other) : other;
    return block.kind === this.kind && this.prefix <= block.prefix && this.has(block.origin);
  }

  toString() {
    return this.origin.toString() + '/' + this.prefix;
  }

  toJSON() {
    return {
      network: this.origin.toString(),
      prefixLength: this.prefix,
      type: this.kind,
      addressCount: String(this.size())
    };
  }
}

class IpInterval {
  constructor(low, high) {
    let first = IpTools.parse(low);
    let second = IpTools.parse(high);
    if (first.kind !== second.kind) throw new Error('Span endpoints must be the same IP version');
    if (first.order(second) > 0) [first, second] = [second, first];
    this.low = first;
    this.high = second;
    this.kind = first.kind;
  }

  // "start-end", or an existing interval.
  static parse(spec) {
    if (spec instanceof IpInterval) return spec;
    const ends = String(spec).split('-');
    if (ends.length !== 2) throw new Error('Invalid address span; expected "start-end"');
    return new IpInterval(ends[0].trim(), ends[1].trim());
  }

  has(address) {
    const candidate = address instanceof IpAddress ? address : IpTools.parse(address);
    if (candidate.kind !== this.kind) return false;
    return this.low.order(candidate) <= 0 && this.high.order(candidate) >= 0;
  }

  covers(address) {
    return this.has(address);
  }

  size() {
    return this.high.asBigInt() - this.low.asBigInt() + 1n;
  }

  *all() {
    const until = this.high.asBigInt();
    const version = this.kind === V4 ? 4 : 6;
    for (let value = this.low.asBigInt(); value <= until; value += 1n) yield IpTools.fromInteger(value, version);
  }

  toString() {
    return this.low.toString() + '-' + this.high.toString();
  }

  toJSON() {
    return {
      start: this.low.toString(),
      end: this.high.toString(),
      type: this.kind,
      addressCount: String(this.size())
    };
  }
}

// Text → IpAddress. Accepts dotted IPv4 (with hex and octal parts), IPv6 with
// "::", an optional "%zone", a trailing dotted IPv4, and [brackets].
const Grammar = {
  address(input) {
    if (typeof input !== 'string') throw new Error('Address must be a string');
    let text = input.trim();
    if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
    return text.includes(':') ? Grammar.v6(text) : Grammar.v4(text);
  },

  splitCidr(cidr) {
    const parts = cidr.match(/^(.+)\/([\d.]+)$/);
    if (parts === null) throw new Error('Invalid CIDR format');
    return [parts[1], parts[2]];
  },

  // Exactly four parts, each starting with a digit and holding a valid number.
  v4(text) {
    const parts = text.split('.');
    const values = parts.map(part => (/^\d[0-9a-fx]*$/i.test(part) ? Grammar.octet(part) : null));
    if (parts.length !== 4 || values.includes(null)) throw new Error('Invalid IPv4 format');
    return new IpAddress(values.map(value => bitsOfInteger(value, 8)).join(''), V4);
  },

  // A decimal, 0x-hex or 0-octal number from 0 to 255; null otherwise.
  octet(text) {
    let value = null;
    if (/^0x[0-9a-f]+$/i.test(text)) value = Number.parseInt(text, 16);
    else if (text.length > 1 && text[0] === '0') value = /^0[0-7]+$/.test(text) ? Number.parseInt(text, 8) : null;
    else if (/^\d+$/.test(text)) value = Number.parseInt(text, 10);
    return value !== null && value >= 0 && value <= 255 ? value : null;
  },

  v6(input) {
    let text = input;
    let zoneId = null;
    const zone = /%(.+)$/.exec(text);
    if (zone) {
      zoneId = zone[1];
      text = text.slice(0, zone.index);
    }
    const dottedTail = /^(.+:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
    if (!dottedTail) return new IpAddress(Grammar.groups(text, 8), V6, { zoneId });
    const head = dottedTail[1].endsWith('::') ? dottedTail[1] : dottedTail[1].slice(0, -1);
    const headBits = Grammar.groups(head, 6);
    return new IpAddress(headBits + Grammar.v4(dottedTail[2]).bits, V6, { zoneId });
  },

  // Expands "::" and turns `count` hex groups into bits.
  groups(text, count) {
    let groups;
    if (text.includes('::')) {
      const halves = text.split('::');
      if (halves.length > 2) throw new Error('Multiple :: not allowed');
      const [left, right] = halves.map(half => (half ? half.split(':') : []));
      const missing = count - left.length - right.length;
      if (missing < 1) throw new Error(`Expected at most ${count} IPv6 segments around ::`);
      groups = left.concat(new Array(missing).fill('0'), right);
    } else {
      groups = text.split(':');
      if (groups.length !== count) throw new Error(`Expected ${count} IPv6 segments`);
    }
    return groups
      .map(group => {
        if (!/^[0-9a-f]{1,4}$/i.test(group)) throw new Error('Invalid IPv6 segment');
        return bitsOfInteger(Number.parseInt(group, 16), 16);
      })
      .join('');
  }
};

const PrivateBlocks = {
  forKind: kind =>
    kind === V4
      ? ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '127.0.0.0/8']
      : ['fc00::/7', '::1/128'],
  localNetworks: () => ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'],
  sharedAddressSpace: () => ['100.64.0.0/10']
};

const SPECIAL_BLOCKS = {
  loopback: { [V4]: ['127.0.0.0/8'], [V6]: ['::1/128'] },
  linkLocal: { [V4]: ['169.254.0.0/16'], [V6]: ['fe80::/10'] },
  multicast: { [V4]: ['224.0.0.0/4'], [V6]: ['ff00::/8'] },
  reserved: {
    [V4]: [
      '0.0.0.0/8',
      '192.0.0.0/24',
      '192.0.2.0/24',
      '192.88.99.0/24',
      '198.18.0.0/15',
      '198.51.100.0/24',
      '203.0.113.0/24',
      '240.0.0.0/4'
    ],
    [V6]: ['100::/64', '2001:db8::/32']
  },
  transition: { [V4]: [], [V6]: ['64:ff9b::/96', '2001::/32', '2002::/16'] }
};
// Anything that is not "ipv4" counts as IPv6. Each call returns a fresh list.
const blocksFor = (group, kind) => SPECIAL_BLOCKS[group][kind === V4 ? V4 : V6].slice();
const SpecialBlocks = {
  loopbackBlocks: kind => blocksFor('loopback', kind),
  linkLocalBlocks: kind => blocksFor('linkLocal', kind),
  multicastBlocks: kind => blocksFor('multicast', kind),
  reservedBlocks: kind => blocksFor('reserved', kind),
  transitionBlocks: kind => blocksFor('transition', kind)
};

const attempt = test => {
  try {
    return test();
  } catch (_) {
    return false;
  }
};

const IpTools = {
  parse: input => (input instanceof IpAddress ? input : Grammar.address(input)),
  cidr: text => CidrBlock.parse(text),
  interval: spec => IpInterval.parse(spec),

  fromInteger(value, version = 4) {
    if (version !== 4 && version !== 6) throw new Error('Version must be 4 or 6');
    const width = version === 4 ? 32 : 128;
    const number = BigInt(value);
    if (number < 0n || number >= 1n << BigInt(width)) throw new Error(`Value out of range for IPv${version}`);
    return new IpAddress(bitsOfInteger(number, width), kindOfVersion(version));
  },

  prefixOfMask(mask) {
    const address = IpTools.parse(mask);
    if (address.kind !== V4) throw new Error('Netmasks are only supported for IPv4');
    if (!/^1*0*$/.test(address.bits)) throw new Error(`Invalid netmask: ${mask}`);
    return address.bits.split('1').length - 1;
  },

  maskOfPrefix(prefix, version = 4) {
    const width = version === 6 ? 128 : 32;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > width) throw new Error(`Invalid prefix length: ${prefix}`);
    return new IpAddress(ones(prefix) + zeros(width - prefix), version === 6 ? V6 : V4);
  },

  fromOctets(bytes) {
    if (!Array.isArray(bytes) || ![4, 16].includes(bytes.length)) {
      throw new Error('Expected 4 (IPv4) or 16 (IPv6) bytes');
    }
    const bits = bytes
      .map(byte => {
        if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
          throw new Error('Byte values must be integers between 0 and 255');
        }
        return bitsOfInteger(byte, 8);
      })
      .join('');
    return new IpAddress(bits, bytes.length === 4 ? V4 : V6);
  },

  valid: input => attempt(() => Boolean(IpTools.parse(input))),
  isV4: input => attempt(() => IpTools.parse(input).kind === V4),
  isV6: input => attempt(() => IpTools.parse(input).kind === V6),
  inPrivateRange: input => IpTools.parse(input).inPrivateRange(),
  inPublicRange: input => IpTools.parse(input).inPublicRange(),
  inLoopbackRange: input => IpTools.parse(input).inLoopbackRange(),
  inLinkLocalRange: input => IpTools.parse(input).inLinkLocalRange(),
  inMulticastRange: input => IpTools.parse(input).inMulticastRange(),
  isAllZero: input => IpTools.parse(input).isAllZero(),
  inReservedRange: input => IpTools.parse(input).inReservedRange(),
  inSpecialRange: input => IpTools.parse(input).inSpecialRange()
};

const IP_RANGER_EXPORTS = { IpTools, IpAddress, CidrBlock, IpInterval, PrivateBlocks, SpecialBlocks };
if (typeof module !== 'undefined' && module.exports) module.exports = IP_RANGER_EXPORTS;
else if (typeof window !== 'undefined') Object.assign(window, IP_RANGER_EXPORTS);
Object.assign(globalThis, IP_RANGER_EXPORTS);
