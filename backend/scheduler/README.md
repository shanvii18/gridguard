# backend/scheduler/ (logic: Manas · Lambda wiring: Shanvi, Day 2)

Greedy, deadline-aware, closed-loop scheduler (playbook slide 08). Triggered by EventBridge / API; writes Plans; commands to `gridguard/cmd/{flat_id}`.
