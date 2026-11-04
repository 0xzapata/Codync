#!/bin/sh
# Fails if any SwiftUI animation site bypasses the Reduce Motion gate.
#
# The check reads each call's own argument, so a gate written anywhere else on the line, or
# in a comment, does not excuse the call. The parsing lives in check-ios-motion.py next to
# this file; run this from anywhere in the repository.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 "$here/check-ios-motion.py"
