"""Checks the Windows helper's whole-second clock (Apple Music's timing). Run: python test_now.py"""
import importlib.util
import math
import random

spec = importlib.util.spec_from_file_location("now", "now.py")
now = importlib.util.module_from_spec(spec)
spec.loader.exec_module(now)

# Songs with a known start, reports every 1.015-1.05 s rounded down to whole seconds, timestamps a few ms off.
random.seed(7)
worst = {1: 0.0, 60: 0.0}
for _ in range(300):
    start, period = random.uniform(1000, 2000), random.uniform(1.015, 1.05)
    t, clock = start + random.uniform(0, 1.5), now.WholeSecondClock()
    for k in range(1, 61):
        clock.report(math.floor(t - start), t + random.uniform(-0.01, 0.01))
        probe = t + random.uniform(0, period)
        if k in worst:
            worst[k] = max(worst[k], abs(clock.position(probe) - (probe - start)))
        t += period
assert worst[1] <= 0.52, worst  # never more than half a second off, from the first report
assert worst[60] <= 0.05, worst  # and within a few hundredths after a minute

# A pause, then playing on from the same spot: the known start is kept, not reset.
clock = now.WholeSecondClock(start=100.0)
clock.report(10, 110.4)
assert abs(clock.position(111.0) - 11.0) <= 0.1, clock.position(111.0)
print("whole-second clock: ok", {k: round(v, 3) for k, v in worst.items()})
