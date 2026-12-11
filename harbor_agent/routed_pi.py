"""Harbor agent: Harbor's own Pi adapter plus the Copperline router extension.

Use with:  harbor run -a harbor_agent.routed_pi:RoutedPi -m openrouter/copper-auto ...
It installs Pi exactly as Harbor's `pi` agent does, then copies ./router into Pi's global
extension folder inside the task container, so Pi auto-loads it. The router writes its
decision traces to /logs/agent/copper/, which Harbor copies back into the job folder.
"""

from pathlib import Path
from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment

ROUTER_DIR = Path(__file__).resolve().parent.parent / "router"
REMOTE_STAGING = "/tmp/copper-router-src"


class RoutedPi(Pi):
    async def configure(self, environment: BaseEnvironment) -> None:
        await super().configure(environment)
        await environment.upload_dir(ROUTER_DIR, REMOTE_STAGING)
        target = "$HOME/.pi/agent/extensions/copper-router"
        await self.exec_as_root(
            environment,
            command=f"chmod -R a+rX {REMOTE_STAGING} && mkdir -p /logs/agent/copper && chmod 777 /logs/agent/copper",
        )
        await self.exec_as_agent(
            environment,
            command=(
                f"mkdir -p {target} && "
                f"cp -r {REMOTE_STAGING}/index.ts {REMOTE_STAGING}/src "
                f"{REMOTE_STAGING}/policy.json {REMOTE_STAGING}/package.json {target}/ && "
                f"rm -rf {target}/node_modules && ls {target}"
            ),
        )
