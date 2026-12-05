export function submissionNameChanges({ company, role, packet }) {
  const changes = [];
  if (packet?.company && packet.company !== company)
    changes.push("Company at submission: " + packet.company);
  if (packet?.role && packet.role !== role)
    changes.push("Role at submission: " + packet.role);
  return changes;
}
