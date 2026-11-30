import { useJobsList } from "../hooks/useJobs";
import { JobCard } from "./JobsSection";

// A store's import job, shown on its own Integrations section instead of the
// Jobs page (the backend lists these jobs as listed=False, so the Jobs page
// never sees them). Same pattern as the players_fill card on the Game Details
// Settings page: find the job in the list response and render the whole
// JobCard — name, status chip, schedule switch, description, Run button,
// last-run line, failure details — only when the job is present.
const IntegrationImportJobCard = ({ jobId }: { jobId: string }) => {
  const { data: jobs } = useJobsList();
  const job = jobs?.find((candidate) => candidate.id === jobId);
  if (!job) return null;
  return <JobCard job={job} />;
};

export default IntegrationImportJobCard;
