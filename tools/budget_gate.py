#!/usr/bin/env python3
"""Same as `circle-take budget`, for running straight from a clone."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from circle_take.budget import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
