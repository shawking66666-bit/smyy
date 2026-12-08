export default `
math {
  font-family: var(--font-math, "Cambria Math", "STIX Two Math", "Latin Modern Math", "Segoe UI Symbol", "Apple Symbols", math, serif);
  font-size: 1.05em;
  line-height: 1.35;
}
.case-math-block {
  display: block;
  overflow-x: auto;
  padding: 0.4em 0;
  margin: 0.5em 0;
  white-space: normal;
}
.case-math-block > math {
  width: max-content;
  margin-inline: auto;
  font-size: 1.1em;
}
.case-doc-text { white-space: pre-wrap; overflow-wrap: anywhere; }
`
