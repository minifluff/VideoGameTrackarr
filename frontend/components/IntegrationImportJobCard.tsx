import { useJobStatus } from "../hooks/useJobs";
import { JobCard } from "./JobsSection";

// A store's import job, shown on its own Integrations section instead of the
// Jobs page. The jobs list endpoint only returns listed jobs, so the card
// reads its job through the single-job status endpoint (which answers for any
// registered job id, listed or not) — the whole JobCard: name, status chip,
// schedule switch, description, Run button, last-run line, failure details —
// only when the job is present.
const IntegrationImportJobCard = ({ jobId }: { jobId: string }) => {
  const { data: job } = useJobStatus(jobId);
  if (!job) return null;
  return <JobCard job={job} />;
};

export default IntegrationImportJobCard;
