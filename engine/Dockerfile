# The rules engine image: PolicyEngine-US pinned, with Second Read's engine files.
# Built for local mode (BoxLite with outbound network off) and for cloud sandboxes.
FROM python:3.12-slim
RUN pip install --no-cache-dir policyengine-us==2.222.14 && python -c "from policyengine_us import Simulation"
COPY budget.py standards.json serve.py /opt/sr/engine/
