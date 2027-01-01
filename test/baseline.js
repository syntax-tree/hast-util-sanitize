/**
 * @import {Root} from 'hast'
 */

import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import process from 'node:process'
import {ariaAttributes} from 'aria-attributes'
import {h} from 'hastscript'
import {fromHtml} from 'hast-util-from-html'
import {defaultSchema} from 'hast-util-sanitize'
import {toHtml} from 'hast-util-to-html'
import {htmlElementAttributes} from 'html-element-attributes'
import {htmlTagNames} from 'html-tag-names'
import {visit} from 'unist-util-visit'

const schemaAncestors = defaultSchema.ancestors
const schemaAttributes = defaultSchema.attributes
const schemaClobber = defaultSchema.clobber
const schemaTagNames = defaultSchema.tagNames

assert.ok(schemaAncestors, 'should have `defaultSchema.ancestors`')
assert.ok(schemaAttributes, 'should have `defaultSchema.attributes`')
assert.ok(schemaClobber, 'should have `defaultSchema.clobber`')
assert.ok(schemaTagNames, 'should have `defaultSchema.tagNames`')

const root = h()

root.children.push({
  type: 'comment',
  value:
    'This file is generated. Did it change? Please paste it into a markdown (`.md`) Gist on GH, copy/paste GHs `<article>` into `github.html`, and run this script again.'
})

/** @type {Set<string>} */
let allAttributes = new Set()
/** @type {string} */
let tagName

// To do: aria.
for (tagName in htmlElementAttributes) {
  if (Object.hasOwn(htmlElementAttributes, tagName)) {
    for (const key of htmlElementAttributes[tagName]) {
      allAttributes.add(key)
    }
  }
}

for (const key of ariaAttributes) {
  allAttributes.add(key)
}

// Check whether GH allows weird things in other places.
allAttributes.add('dataFootnoteRef') // On the `a` of footnote calls.
allAttributes.add('dataFootnotes') // On the `section` of footnotes.
allAttributes.add('dataFootnoteBackref') // On the `a` of footnote backreferences.

allAttributes = new Set([...allAttributes].sort())

for (const name of htmlTagNames) {
  /** @type {Record<string, string>} */
  const properties_ = {}

  // Attributes on other elements are useless, and GH does not render big files.
  if (schemaTagNames.includes(name)) {
    for (const attribute of allAttributes) {
      properties_[attribute] = 'x'
    }
  }

  delete properties_.type

  if (root.children.length > 0) {
    root.children.push({type: 'text', value: '\n\n'})
  }

  let element = h(name, properties_, [])

  if (Object.hasOwn(schemaAncestors, name)) {
    const ancestor = schemaAncestors[name][0]
    element = h(ancestor, element)
  }

  root.children.push(element)
}

// Some other combinations to check.
// Things that GH generates, but might not be possible to author by hand.
/** @type {Array<[string, string, string]>} */
const extras = [
  ['a', 'className', 'data-footnote-backref'],
  ['code', 'className', 'language-javascript'],
  ['code', 'className', 'language-js'],
  ['code', 'className', 'language-markdown'],
  ['h2', 'id', 'footnote-label'],
  ['h2', 'className', 'sr-only'],
  ['input', 'disabled', 'disabled'],
  ['input', 'type', 'checkbox'],
  ['li', 'className', 'task-list-item'],
  ['ol', 'className', 'contains-task-list'],
  ['section', 'className', 'footnotes'],
  ['section', 'dataFootnotes', 'x'],
  ['ul', 'className', 'contains-task-list']
]

for (const [tagName, key, value] of extras) {
  root.children.push({type: 'text', value: '\n\n'}, h(tagName, {[key]: value}))
}

// Final EOL.
root.children.push({type: 'text', value: '\n'})

const document = toHtml(root)

await fs.writeFile(new URL('input.html', import.meta.url), document)

const githubReferenceHtml = String(
  await fs.readFile(new URL('github.html', import.meta.url))
)

const tree = fromHtml(githubReferenceHtml, {fragment: true})

normalize(tree)

await fs.writeFile(new URL('github.html', import.meta.url), toHtml(tree))

/** @type {Set<string>} */
const tagNamesSeen = new Set()
/** @type {Set<string>} */
const propertyNamesSeen = new Set()

const schemaPropertyNames = Object.values(schemaAttributes)
  .flat()
  .map((d) => (typeof d === 'string' ? d : d[0]))
  .sort()

visit(tree, function (node) {
  if (node.type === 'element') {
    check(
      schemaTagNames.includes(node.tagName),
      'tag name `' +
        node.tagName +
        '` was found in GH response but not defined in schema'
    )

    tagNamesSeen.add(node.tagName)

    const entries = new Set(
      [
        ...(schemaAttributes[node.tagName] || []),
        ...(schemaAttributes['*'] || [])
      ]
        .map((d) => (typeof d === 'string' ? d : d[0]))
        .sort()
    )

    /** @type {string} */
    let property

    for (property in node.properties) {
      if (Object.hasOwn(node.properties, property)) {
        propertyNamesSeen.add(property)

        // Allowed on all elements by GH, but only on `input` by us.
        if (property === 'disabled') {
          continue
        }

        let value = node.properties[property]

        check(
          entries.has(property),
          'property `' +
            property +
            '` was found in GH response (on `' +
            node.tagName +
            '`) but not defined in `schema.attributes` (global or specific to the element)'
        )

        if (Array.isArray(value)) {
          value = value[0]
        }

        if (value === 'user-content-x') {
          check(
            schemaClobber.includes(property),
            'property `' +
              property +
              '` was found in GH response (on `' +
              node.tagName +
              '`) with a clobber prefix, but not defined in `schema.clobber`'
          )
        }

        if (
          // Boolean.
          value === true ||
          // Value we set it to.
          value === 'x' ||
          // Value GH sets it to with a clobber prefix.
          value === 'user-content-x' ||
          // Footnotes.
          (node.tagName === 'a' &&
            property === 'ariaDescribedBy' &&
            value === 'footnote-label') ||
          (node.tagName === 'a' &&
            property === 'className' &&
            value === 'data-footnote-backref') ||
          (node.tagName === 'section' &&
            property === 'className' &&
            value === 'footnotes') ||
          (node.tagName === 'h2' &&
            property === 'id' &&
            (value === 'footnote-label' ||
              value === 'user-content-footnote-label')) ||
          (node.tagName === 'h2' &&
            property === 'className' &&
            value === 'sr-only')
        ) {
          continue
        }

        console.log(
          'Unexpected key `%s` (`%s`) on <%s>',
          property,
          value,
          node.tagName
        )
      }
    }
  }
})

for (const name of schemaTagNames) {
  // Not normally allowed when manually authoring markdown.
  if (name === 'input') continue

  check(
    tagNamesSeen.has(name),
    'tag name `' + name + '` was not found in GH response'
  )
}

for (const name of schemaPropertyNames) {
  // No longer allowed by GH, but still by us.
  if (name === 'border') continue
  // Used by us for task lists.
  if (name === 'className') continue
  // Used by us for inputs.
  if (name === 'type') continue

  check(
    propertyNamesSeen.has(name),
    'property name `' + name + '` was not found in GH response'
  )
}

/**
 * Report a problem, and go on.
 *
 * @param {boolean} ok
 *   Whether things are fine.
 * @param {string} message
 *   Message.
 * @returns {undefined}
 *   Nothing.
 */
function check(ok, message) {
  if (!ok) {
    console.error(message)
    process.exitCode = 1
  }
}

/**
 * Remove things that GH adds after sanitizing.
 *
 * @param {Root} tree
 *   Tree of GH response.
 * @returns {undefined}
 *   Nothing.
 */
function normalize(tree) {
  visit(tree, 'element', function (node, index, parent) {
    if (!parent || index === undefined) return

    const {properties} = node
    const className = Array.isArray(properties.className)
      ? properties.className
      : []

    // Permalinks in headings.
    if (className.includes('anchor')) {
      parent.children.splice(index, 1)
      return index
    }

    if (
      node.tagName === 'article' ||
      // Custom elements, such as around `<picture>` and `<table>`.
      node.tagName.includes('-') ||
      // Around headings.
      className.includes('markdown-heading') ||
      // Around images.
      properties.target === '_blank'
    ) {
      parent.children.splice(index, 1, ...node.children)
      return index
    }

    if (
      // On headings.
      className.includes('heading-element') ||
      // On `<code>` and `<pre>`.
      className.includes('notranslate')
    ) {
      delete properties.className
    }

    if (properties.dir === 'auto') delete properties.dir
    if (properties.role === 'table') delete properties.role

    if (node.tagName === 'img') {
      delete properties.dataCanonicalSrc
      delete properties.style
    }

    for (const key of ['href', 'id', 'src']) {
      const value = properties[key]

      if (typeof value === 'string') {
        properties[key] = value
          // Relative links, which point to the gist.
          .replace(/^\/[^/]+\/[\da-f]+#(?:user-content-)?file-/, '')
          // Hashes in footnotes, which are different each time.
          .replace(/-[\da-f]{32}$/, '')
      }
    }
  })
}
