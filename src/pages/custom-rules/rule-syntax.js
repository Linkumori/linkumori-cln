/*
 * Linkumori — src/pages/custom-rules/rule-syntax.js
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
 * The syntax checks a provider must pass before it is saved: known fields
 * and options, well-formed rule objects, and mistakes that are valid JSON
 * but silently do the wrong thing. Every check throws an Error with a
 * translated message; the first problem found wins.
 */

import { i18n, isRecordObject } from './utils.js';

const CLN = globalThis.LinkumoriRuleFormat;

export const FIELDS_OF_PROVIDER = CLN.FIELDS_OF_PROVIDER;

const PROVIDER_ARRAY_FIELDS = CLN.LIST_FIELDS;

export const LISTS_TAKING_OBJECTS = CLN.LISTS_WITH_RULES;

const FIELD_LISTS = Object.freeze(['rules', 'referral', 'paramRedirects']);

export const LISTS_IN_RUN_ORDER = CLN.ORDERABLE_LISTS;

const LISTS_WITH_REFERRAL = CLN.REFERRAL_KEY_LISTS;

export const VALID_RULE_ID = /^[a-z0-9][a-z0-9_-]*$/;

const DEFAULT_SCHEME_LISTS = CLN.REDIRECT_LISTS;

const KEYS_OF_RULE = Object.freeze([
  ...CLN.RULE_KEYS,
  '_linkumoriActivationIds',
  '_linkumoriSource',
  '_linkumoriNoRedirect'
]);

const OPTIONS_WITH_VALUE = new Set(['removeparam', 'domain', 'to', 'method', 'clean-history']);
const INVERTIBLE_OPTIONS = new Set([
  'document',
  'subdocument',
  'script',
  'stylesheet',
  'image',
  'imageset',
  'media',
  'object',
  'other',
  'ping',
  'websocket',
  'xmlhttprequest',
  'font'
]);
const PLAIN_OPTIONS = new Set([
  'first-party',
  'third-party',
  'strict-first-party',
  'strict-third-party',
  'match-case',
  ...INVERTIBLE_OPTIONS
]);
const HTTP_METHODS = ['get', 'head', 'options', 'post', 'put', 'patch', 'delete', 'connect'];
const BOOLEAN_WORDS = ['true', 'false', '1', '0', 'yes', 'no'];

const listOf = (provider, field) => (Array.isArray(provider[field]) ? provider[field] : []);

export const totalEntries = entries => (Array.isArray(entries) ? entries.length : 0);

export function asPatternList(value) {
  if (Array.isArray(value)) {
    return value
      .filter(item => typeof item === 'string')
      .map(item => item.trim())
      .filter(item => item.length > 0);
  }
  return typeof value === 'string' && value.trim().length > 0 ? [value.trim()] : [];
}

export function normalizeHostHintsValue(value) {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\r?\n|,/) : [];
  const unique = [
    ...new Set(
      values
        .filter(item => typeof item === 'string')
        .map(item => item.trim())
        .filter(Boolean)
    )
  ];
  if (unique.length === 0) return '';
  return unique;
}

export function formatHostHintsValue(value) {
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string' && item.trim()).join('\n');
  return typeof value === 'string' ? value : '';
}

export function textOfEntry(entry) {
  if (typeof entry === 'string') return entry;
  return isRecordObject(entry) && typeof entry.matchPattern === 'string' ? entry.matchPattern : '';
}

export function namesOfEntry(entry) {
  if (!isRecordObject(entry)) return [];
  return [entry.id, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(name => typeof name === 'string');
}

function rejectOtherKeys(value, allowedKeys, label) {
  for (const key of Object.keys(value || {})) {
    if (!allowedKeys.includes(key)) throw new Error(i18n('editor_syntax_unknown_key', label, key));
  }
}

export function checkListFields(provider, providerName = '') {
  for (const key of PROVIDER_ARRAY_FIELDS) {
    if (provider[key] !== undefined && !Array.isArray(provider[key])) {
      throw new Error(i18n('editor_syntax_list_not_array', providerName || 'Provider', key));
    }
  }
}

function removeparamOptionsIn(text) {
  const shared = globalThis.LinkumoriRemoveParam;
  const options = shared.removeparamOptionsIn(text);
  if (!options.some(option => /^removeparam(?:=|$)/i.test(option))) return null;
  const modifiers = String(text)
    .slice(shared.modifierStart(text) + 1)
    .replace(/\/(?:\\.|[^/\\])*\//g, '');
  if (/(?:^|,)\s*(?:,|$)/.test(modifiers)) options.push('');
  return options;
}

export const isRemoveparamLine = text => removeparamOptionsIn(text) !== null;

function splitRawRule(matchPattern) {
  const scoped = globalThis.LinkumoriRemoveParam.splitRawRule(String(matchPattern || ''));
  return scoped && { ...scoped, pattern: String(scoped.pattern).trim() };
}

function checkRedirectLine(entry, label) {
  const markerIndex = entry.indexOf('$redirect=');
  const pattern = markerIndex === -1 ? '' : entry.slice(0, markerIndex).trim();
  const target = markerIndex === -1 ? '' : entry.slice(markerIndex + '$redirect='.length).trim();
  if (!pattern || !target) throw new Error(i18n('editor_syntax_redirect_entry_format', label));
  if (!LinkumoriIdentity.acceptsRedirectTarget(target)) {
    throw new Error(i18n('editor_syntax_redirect_target_not_http', label));
  }
}

function checkStep(preprocessor, prefix) {
  if (!isRecordObject(preprocessor)) throw new Error(i18n('editor_syntax_must_be_object', prefix));
  rejectOtherKeys(preprocessor, ['type', 'inputs'], prefix);
  if (typeof preprocessor.type !== 'string' || preprocessor.type.trim() === '') {
    throw new Error(i18n('editor_syntax_preprocessor_type_empty', prefix));
  }
  const supported = CLN.STEP_TYPES;
  if (!supported.includes(preprocessor.type)) {
    throw new Error(i18n('editor_syntax_preprocessor_type_unsupported', prefix, supported.join(', ')));
  }
  const { inputs } = preprocessor;
  if (inputs !== undefined && (!Array.isArray(inputs) || inputs.some(input => !Number.isInteger(input) || input < 1))) {
    throw new Error(i18n('editor_syntax_preprocessor_inputs', prefix));
  }
}

const isStringList = value => Array.isArray(value) && value.every(item => typeof item === 'string');

function checkRuleObject(rule, providerName, fieldName, index) {
  const prefix = `${providerName || 'Provider'}: ${fieldName}[${index}]`;
  const fail = (key, ...args) => {
    throw new Error(i18n(key, prefix, ...args));
  };
  if (!isRecordObject(rule)) fail('editor_syntax_rule_must_be_string_or_object');
  if (rule.order !== undefined) fail('editor_syntax_order_not_used');
  rejectOtherKeys(rule, KEYS_OF_RULE, prefix);
  if (typeof rule.matchPattern !== 'string') fail('editor_syntax_not_string', 'matchPattern');
  if (rule.replacePattern !== undefined && typeof rule.replacePattern !== 'string')
    fail('editor_syntax_not_string', 'replacePattern');
  if (rule.targetId !== undefined) {
    if (typeof rule.targetId !== 'string' || !rule.targetId) fail('editor_syntax_target_id_not_rule_id');
    if (fieldName !== 'rawRules') fail('editor_syntax_target_id_only_raw_rules');
  }
  if (rule.flags !== undefined && typeof rule.flags !== 'string') fail('editor_syntax_not_string', 'flags');
  if (rule.referral !== undefined) {
    if (typeof rule.referral !== 'boolean') fail('editor_syntax_not_boolean', 'referral');
    if (!LISTS_WITH_REFERRAL.includes(fieldName)) {
      fail('editor_syntax_no_effect', 'referral', fieldName, LISTS_WITH_REFERRAL.join(', '));
    }
  }
  if (rule.active !== undefined && typeof rule.active !== 'boolean') fail('editor_syntax_not_boolean', 'active');
  if (rule.id !== undefined && typeof rule.id !== 'string') fail('editor_syntax_not_string', 'id');
  if (rule.id !== undefined && !VALID_RULE_ID.test(rule.id)) fail('editor_syntax_id_pattern', VALID_RULE_ID.source);
  if (
    rule.aliases !== undefined &&
    (!Array.isArray(rule.aliases) ||
      rule.aliases.some(alias => typeof alias !== 'string' || !VALID_RULE_ID.test(alias)))
  ) {
    fail('editor_syntax_aliases_pattern', VALID_RULE_ID.source);
  }
  if (rule.aliases !== undefined && rule.id !== undefined && rule.aliases.includes(rule.id)) {
    fail('editor_syntax_aliases_contain_own_id');
  }
  if (rule.description !== undefined && typeof rule.description !== 'string')
    fail('editor_syntax_not_string', 'description');
  if (rule.cleanHistory !== undefined && typeof rule.cleanHistory !== 'boolean') {
    fail('editor_syntax_not_boolean', 'cleanHistory');
  }
  if (rule.exceptions !== undefined && !isStringList(rule.exceptions))
    fail('editor_syntax_not_string_list', 'exceptions');
  if (rule.resourceTypes !== undefined && (!isStringList(rule.resourceTypes) || rule.resourceTypes.includes('all')))
    fail('editor_syntax_not_string_list', 'resourceTypes');
  if (rule.preprocessors !== undefined && !Array.isArray(rule.preprocessors))
    fail('editor_syntax_preprocessors_not_array');
  if ((rule.preprocessors || []).length > CLN.MOST_STEPS) {
    fail('editor_syntax_preprocessors_too_many', String(CLN.MOST_STEPS));
  }
  if (rule.defaultScheme !== undefined) {
    if (!CLN.DEFAULT_SCHEMES.includes(rule.defaultScheme)) fail('editor_syntax_default_scheme_invalid');
    if (!DEFAULT_SCHEME_LISTS.includes(fieldName)) {
      fail('editor_syntax_no_effect', 'defaultScheme', fieldName, DEFAULT_SCHEME_LISTS.join(', '));
    }
  }
  if (rule.decodeTarget !== undefined) {
    if (typeof rule.decodeTarget !== 'boolean') fail('editor_syntax_not_boolean', 'decodeTarget');
    if (!DEFAULT_SCHEME_LISTS.includes(fieldName)) {
      fail('editor_syntax_no_effect', 'decodeTarget', fieldName, DEFAULT_SCHEME_LISTS.join(', '));
    }
  }
  (rule.preprocessors || []).forEach((preprocessor, i) => checkStep(preprocessor, `${prefix}.preprocessors[${i}]`));

  const flags = typeof rule.flags === 'string' ? rule.flags : null;
  const scoped = fieldName === 'rawRules' ? splitRawRule(rule.matchPattern) : null;
  if (rule.matchPattern.trim().startsWith('|') && (fieldName === 'exceptions' || fieldName === 'redirections')) {
    if (fieldName === 'redirections') checkRedirectLine(rule.matchPattern, prefix);
  } else if (scoped) {
    new RegExp(scoped.regex, flags ?? 'gi');
  } else {
    new RegExp(rule.matchPattern, flags ?? 'i');
  }
  (rule.exceptions || []).forEach(exception => new RegExp(exception));
}

function isKnownRemoveParamOption(option) {
  const lower = option.toLowerCase();
  if (lower.includes('=')) return OPTIONS_WITH_VALUE.has(lower.split('=')[0]);
  return (
    lower === 'removeparam' ||
    PLAIN_OPTIONS.has(lower) ||
    (lower.startsWith('~') && INVERTIBLE_OPTIONS.has(lower.slice(1)))
  );
}

function checkNames(provider, providerName = '') {
  const label = providerName || 'Provider';
  for (const key of Object.keys(provider)) {
    if (!FIELDS_OF_PROVIDER.includes(key)) throw new Error(i18n('editor_syntax_unknown_field', label, key));
  }
  for (const fieldName of FIELD_LISTS) {
    listOf(provider, fieldName).forEach((entry, index) => {
      const where = `${label}: ${fieldName}[${index}]`;
      const text = textOfEntry(entry);
      if (fieldName === 'paramRedirects' && text.trim().startsWith('@@')) {
        throw new Error(i18n('editor_syntax_param_redirect_exception', where));
      }
      const options = removeparamOptionsIn(text);
      if (!options) return;
      const removeParam = options.find(option => /^removeparam=/i.test(option));
      const escapeProblem = removeParam
        ? LinkumoriIdentity.removeParamEscapeIssue(removeParam.slice(removeParam.indexOf('=') + 1))
        : null;
      if (escapeProblem) throw new Error(`${where} ${escapeProblem}`);
      const unknown = options.find(option => !isKnownRemoveParamOption(option));
      if (unknown !== undefined) {
        throw new Error(i18n('editor_syntax_unknown_removeparam_option', where, unknown));
      }
    });
  }
  listOf(provider, 'redirections').forEach((entry, index) => {
    if (typeof entry === 'string' && entry.trim().startsWith('|')) {
      checkRedirectLine(entry, `${label}: redirections[${index}]`);
    }
  });
}

function problemWithOptions(options, isException) {
  const lower = options.map(option => option.toLowerCase());
  for (const option of lower) {
    const name = option.split('=')[0];
    if (name === 'removeparam' || name === 'rawrule') {
      return `has "${name}" among its options; "rawrule=" goes last, once`;
    }
    const known = option.includes('=')
      ? OPTIONS_WITH_VALUE.has(name) && name !== 'removeparam'
      : PLAIN_OPTIONS.has(option) || (option.startsWith('~') && INVERTIBLE_OPTIONS.has(option.slice(1)));
    if (!known) return `has unknown option "${option}"`;
    const value = option.slice(option.indexOf('=') + 1);
    if (['domain', 'to', 'method'].includes(name) && !value.replace(/\|/g, '').trim()) {
      return `has an empty "${name}=" option`;
    }
    if (name === 'method' && value.split('|').some(m => !HTTP_METHODS.includes(m.replace(/^~/, '').trim()))) {
      return `has an unknown method in "${option}"`;
    }
    if (name === 'clean-history' && !BOOLEAN_WORDS.includes(value.trim())) {
      return `"${option}" must be true or false`;
    }
  }
  const has = option => lower.includes(option);
  if (
    (has('first-party') && has('third-party')) ||
    (has('strict-first-party') && has('strict-third-party')) ||
    (has('strict-first-party') && has('third-party')) ||
    (has('strict-third-party') && has('first-party'))
  ) {
    return 'has contradictory first-party/third-party options';
  }
  if (isException && has('match-case')) return 'is an "@@" exception, so "match-case" would do nothing';
  return null;
}

function hasLonePipe(pattern) {
  const text = String(pattern || '').trim();
  return text.startsWith('|') && !text.startsWith('||') && !/^\|(?:\*|[a-z*][a-z0-9+.*-]*:)/i.test(text);
}

const groupsIn = (source, flags) => new RegExp(`${source}|`, flags).exec('').length - 1;

function checkUselessRules(provider, providerName = '') {
  const label = providerName || 'Provider';
  const checkPattern = (pattern, where) => {
    if (!hasLonePipe(pattern)) return;
    const rest = String(pattern).trim().slice(1);
    throw new Error(i18n('editor_syntax_single_pipe', `${label}: ${where}`, pattern, rest));
  };
  const rawText = entry => (typeof entry === 'string' ? entry : isRecordObject(entry) ? entry.matchPattern : '');

  const hasRegexPattern = typeof provider.regexPattern === 'string' && provider.regexPattern.trim() !== '';
  if (hasRegexPattern && asPatternList(provider.domainPatterns).length > 0) {
    throw new Error(i18n('editor_pattern_exclusive', label));
  }
  asPatternList(provider.domainPatterns).forEach((p, i) => checkPattern(p, `domainPatterns[${i}]`));
  asPatternList(provider.hostHints).forEach((p, i) => checkPattern(p, `hostHints[${i}]`));
  for (const fieldName of ['exceptions', 'redirections']) {
    listOf(provider, fieldName).forEach((entry, index) => {
      checkPattern(String(rawText(entry) || '').split('$redirect=')[0], `${fieldName}[${index}]`);
    });
  }
  for (const fieldName of FIELD_LISTS) {
    listOf(provider, fieldName).forEach((entry, index) => {
      const text = typeof entry === 'string' ? entry : isRecordObject(entry) ? String(entry.matchPattern || '') : '';
      const body = text.startsWith('@@') ? text.slice(2) : text;
      if (body.startsWith('/') || !/\$removeparam/i.test(body)) return;
      checkPattern(body.slice(0, body.indexOf('$')), `${fieldName}[${index}]`);
    });
  }

  const rawRules = listOf(provider, 'rawRules');
  const idsOfRawRules = new Set();
  const rawRuleRegexes = new Set();
  for (const entry of rawRules) {
    const text = typeof entry === 'string' ? entry : isRecordObject(entry) ? String(entry.matchPattern || '') : '';
    const scoped = splitRawRule(text);
    if (scoped?.pattern.startsWith('@@')) continue;
    rawRuleRegexes.add(scoped ? scoped.regex : text);
    getRuleEntryNamesLoose(entry).forEach(name => idsOfRawRules.add(name));
  }
  rawRules.forEach((entry, index) => {
    const scoped = splitRawRule(rawText(entry));
    const where = `${label}: rawRules[${index}]`;
    const fail = (key, ...args) => {
      throw new Error(i18n(key, where, ...args));
    };
    const targetId = isRecordObject(entry) ? entry.targetId : undefined;
    const isException = !!scoped && scoped.pattern.startsWith('@@');
    if (targetId !== undefined && !isException) fail('editor_syntax_target_id_needs_exception');
    if (!scoped) return;
    const optionProblem = problemWithOptions(scoped.options, isException);
    if (optionProblem) throw new Error(`${where} ${optionProblem}`);
    if (isException && typeof targetId === 'string') {
      if (scoped.regex) fail('editor_syntax_target_id_and_regex');
      if (!idsOfRawRules.has(targetId)) fail('editor_syntax_target_id_unknown', targetId);
    } else if (isException && scoped.regex && !rawRuleRegexes.has(scoped.regex)) {
      fail('editor_syntax_exception_regex_unknown', scoped.regex);
    }
    if (isException && isRecordObject(entry)) {
      const key = ['replacePattern', 'preprocessors', 'flags'].find(k => entry[k] !== undefined);
      if (key) fail('editor_syntax_exception_key_no_effect', key);
    }
    if (!isException && !scoped.regex) fail('editor_syntax_raw_rule_missing_regex');
    checkPattern(isException ? scoped.pattern.slice(2).trim() : scoped.pattern, `rawRules[${index}]`);
    if (!scoped.regex) return;
    try {
      new RegExp(scoped.regex, isRecordObject(entry) && typeof entry.flags === 'string' ? entry.flags : 'gi');
    } catch (error) {
      fail('editor_syntax_raw_rule_invalid_regex', error.message);
    }
  });

  listOf(provider, 'redirections').forEach((entry, index) => {
    const source = rawText(entry);
    if (typeof source !== 'string' || source.trim().startsWith('|')) return;
    if (isRecordObject(entry) && typeof entry.replacePattern === 'string' && entry.replacePattern !== '') return;
    let groups;
    try {
      groups = groupsIn(source, isRecordObject(entry) && entry.flags ? entry.flags : 'i');
    } catch (_) {
      return;
    }
    if (groups !== 1) {
      throw new Error(i18n('editor_syntax_redirect_capture_groups', `${label}: redirections[${index}]`, groups));
    }
  });
}

function getRuleEntryNamesLoose(entry) {
  if (!isRecordObject(entry)) return [];
  const names = typeof entry.id === 'string' ? [entry.id] : [];
  return Array.isArray(entry.aliases) ? names.concat(entry.aliases) : names;
}

export function checkEntries(provider, providerName = '') {
  checkNames(provider, providerName);
  checkUselessRules(provider, providerName);
  const firstSeen = new Map();
  for (const fieldName of LISTS_TAKING_OBJECTS) {
    if (!Array.isArray(provider[fieldName])) continue;
    provider[fieldName].forEach((entry, index) => {
      if (typeof entry === 'string') return;
      checkRuleObject(entry, providerName, fieldName, index);
      const here = `${fieldName}[${index}]`;
      for (const name of getRuleEntryNamesLoose(entry)) {
        if (firstSeen.has(name)) {
          throw new Error(
            i18n('editor_syntax_rule_id_reused', providerName || 'Provider', name, here, firstSeen.get(name))
          );
        }
        firstSeen.set(name, here);
      }
    });
  }
}

export function entryProblem(provider, providerName) {
  try {
    checkListFields(provider, providerName);
    checkEntries(provider, providerName);
    return null;
  } catch (error) {
    return error.message;
  }
}
