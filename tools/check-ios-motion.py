#!/usr/bin/env python3
"""Fails if a SwiftUI animation site bypasses the Reduce Motion gate.

Every SwiftUI animation entry point names its animation in its *own* argument, so that is
what gets checked: a call is gated only when the gate is written inside the call's own
balanced parentheses or braces. A gate word elsewhere on the line, or in a comment, does
not excuse it.

Comments and string literals are blanked out before anything is matched, in one pass, so
`//` inside a string (a URL) is not a comment and a `/* Motion.reduced */` comment cannot
stand in for a gate. Matching runs over the whole file rather than line by line, so a call
whose argument spans several lines is read as the one call it is.
"""
import re
import subprocess
import sys

# The gate, as it is written inside a call's own argument.
GATE = re.compile(
    # Motion.reduced(_:reduce:) and the unqualified `reduced` inside Motion.animate itself.
    r'(?:Motion\.)?reduced\('
    r'|resolve\('                      # MotionGate's per-platform resolve
    r'|motionAnimation'                # the gated view modifier
    r'|MotionGate'                     # the gate type itself
    r'|reduceMotion \? nil'            # the inline "off means no animation" ternary
    r'|turning && !reduceMotion'       # the same, for the turning-page animation
    r'|paused:'                        # TimelineView(paused:)
    r'|minimumInterval'                # TimelineView(minimumInterval:)
)

# Calls that take an animation. withAnimation(animation) is WidgetGalleryView's pre-gated
# local, checked below by exact argument rather than by keyword.
CALLS = re.compile(r'\bwithAnimation\b\s*[({]|\.animation\s*\(')
# Transaction entry points take the animation too, but a bare `withTransaction(t)` is how
# this codebase *disables* animation (t.disablesAnimations), so only an inline animation
# is treated as a bypass.
TRANSACTIONS = re.compile(r'\bwithTransaction\s*\(|\.transaction\s*[({]')
CARRIES_ANIMATION = re.compile(r'animation\s*:|\.animation\s*=|Transaction\(\s*animation')

# Swift nesting, deepest first, so a call's own argument ends at its own close.
PAIRS = {'(': ')', '{': '}', '[': ']'}


def blanked(text: str) -> str:
    """`text` with comments and string literals replaced by spaces (same length, same lines)."""
    out = list(text)
    i, n = 0, len(text)

    def blank(a: int, b: int) -> None:
        for k in range(a, min(b, n)):
            if out[k] != '\n':
                out[k] = ' '

    while i < n:
        c = text[i]
        if c == '/' and i + 1 < n and text[i + 1] == '/':
            end = text.find('\n', i)
            end = n if end < 0 else end
            blank(i, end)
            i = end
        elif c == '/' and i + 1 < n and text[i + 1] == '*':
            depth, j = 1, i + 2          # Swift block comments nest
            while j < n and depth:
                if text.startswith('/*', j):
                    depth, j = depth + 1, j + 2
                elif text.startswith('*/', j):
                    depth, j = depth - 1, j + 2
                else:
                    j += 1
            blank(i, j)
            i = j
        elif text.startswith('"""', i):
            end = text.find('"""', i + 3)
            end = n if end < 0 else end + 3
            blank(i, end)
            i = end
        elif c == '"':
            j = i + 1
            while j < n:
                if text[j] == '\\':
                    j += 2
                elif text[j] == '"':
                    j += 1
                    break
                else:
                    j += 1
            blank(i, j)
            i = j
        else:
            i += 1
    return ''.join(out)


def close_of(code: str, start: int) -> int:
    """Index of the delimiter closing the one at `start`, or -1.

    A stack rather than a depth counter: a brace body may hold parentheses of its own
    (`withAnimation { x = Motion.reduced(a, b) }`), and counting every closer would end the
    scan at that `)` and report the call as unpairable.
    """
    if code[start] not in PAIRS:
        return -1
    stack: list[str] = []
    for k in range(start, len(code)):
        ch = code[k]
        if ch in '({[':
            stack.append(PAIRS[ch])
        elif ch in ')}]':
            if not stack or stack[-1] != ch:
                return -1
            stack.pop()
            if not stack:
                return k
    return -1


def offsets(text: str) -> list[int]:
    line = 1
    starts = [0]
    for k, ch in enumerate(text):
        if ch == '\n':
            line += 1
            starts.append(k + 1)
    return starts


def check(path: str, text: str) -> list[tuple[int, str]]:
    code = blanked(text)
    starts = offsets(text)
    problems, seen = [], set()

    def line_of(offset: int) -> int:
        lo, hi = 0, len(starts) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if starts[mid] <= offset:
                lo = mid
            else:
                hi = mid - 1
        return lo + 1

    for pattern, transactions in ((CALLS, False), (TRANSACTIONS, True)):
        for match in pattern.finditer(code):
            open_at = match.end() - 1
            if open_at < 0 or code[open_at] not in PAIRS:
                continue
            close_at = close_of(code, open_at)
            if close_at < 0:
                continue
            argument = text[open_at + 1:close_at]
            # A trailing closure is the animation's body, not its argument, so it is never
            # consulted: withAnimation(.easeIn) { ... } is ungated however its body reads.
            # `withAnimation { }` takes no animation argument at all, so it rides SwiftUI's
            # default animation and is ungated by definition.
            brace_only = not transactions and code[open_at] == '{'
            if not brace_only and GATE.search(argument):
                continue
            if argument.strip() == 'animation':      # WidgetGalleryView's pre-gated local
                continue
            if transactions:
                # Only an inline animation makes a transaction a bypass; a named
                # Transaction variable is out of reach here and documented as such.
                body = text[open_at:close_at + 1]
                if not CARRIES_ANIMATION.search(body) or GATE.search(body):
                    continue
            key = (line_of(match.start()), text[match.start():close_at + 1].strip())
            if key in seen:
                continue
            seen.add(key)
            problems.append((key[0], key[1].split('\n')[0][:120]))
    return sorted(problems)


def main() -> int:
    repo = subprocess.run(['git', 'rev-parse', '--show-toplevel'],
                          capture_output=True, text=True, check=True).stdout.strip()
    files = subprocess.run(['git', 'ls-files', 'apps/ios/*.swift', 'apps/ios/**/*.swift'],
                           cwd=repo, capture_output=True, text=True, check=True).stdout.split()
    failed = 0
    for name in sorted(set(files)):
        with open(f'{repo}/{name}', encoding='utf-8') as handle:
            text = handle.read()
        for line, snippet in check(name, text):
            print(f'{name}:{line}: ungated animation site: {snippet}')
            failed = 1
    if failed:
        print('\nAnimation must go through MotionGate: wrap the animation in '
              'Motion.reduced(_:reduce:) or use motionAnimation. See docs/design/ui-conventions.md.')
    return failed


if __name__ == '__main__':
    sys.exit(main())
