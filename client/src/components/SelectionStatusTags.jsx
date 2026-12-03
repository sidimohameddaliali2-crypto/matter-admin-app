import React from 'react';
import { selectionAcknowledgedExclusion } from '../utils/selectionComponentDetails';

export default function SelectionStatusTags({ meal }) {
  const autoAssigned = meal?.isAutoAssigned === true;
  return <>
    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${autoAssigned ? 'bg-matter-neutral-200 text-matter-neutral-800' : 'bg-blue-100 text-blue-700'}`}>
      {meal?.isUpcomingPlan ? (autoAssigned ? 'Auto assign upcoming plan' : 'Selected upcoming plan') : (autoAssigned ? 'Auto assigned' : 'Selected')}
    </span>
    {selectionAcknowledgedExclusion(meal) && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800">
      Exclusion acknowledged
    </span>}
  </>;
}
