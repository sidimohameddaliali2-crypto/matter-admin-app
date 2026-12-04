#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
results=$(mktemp -d)
container_id=''
cleanup() {
  if [[ -n $container_id ]]; then docker rm -fv "$container_id" >/dev/null; fi
  rm -r "$results"
}
trap cleanup EXIT

require_complete_server_tests() {
  grep -Eq '^# pass [1-9][0-9]*$' "$results/server.tap"
  for metric in fail cancelled skipped todo; do grep -qx "# $metric 0" "$results/server.tap"; done
  grep -E '^# (tests|pass|fail|cancelled|skipped|todo) ' "$results/server.tap" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
}

case "${1:-}" in
  identity)
    node --test .github/scripts/collection-job-repair.test.mjs
    node --test --test-reporter=tap server/middleware/reportingVercelIdentity.test.js \
      server/scripts/reporting-source-operator.test.mjs server/services/fleetDispatch.test.js \
      server/services/fleetDispatchWorker.test.js | tee "$results/server.tap"
    require_complete_server_tests
    ;;
  server)
    container_id=$(docker run -d -p 127.0.0.1:27017:27017 mongo:7.0 --bind_ip_all --replSet reporting)
    mongo() { docker exec "$container_id" mongosh --quiet --eval "$1"; }
    for attempt in {1..30}; do
      if mongo 'quit(db.adminCommand({ping:1}).ok === 1 ? 0 : 1)'; then break; fi
      sleep 2
    done
    mongo 'quit(rs.initiate({_id:"reporting",members:[{_id:0,host:"127.0.0.1:27017"}]}).ok === 1 ? 0 : 1)'
    for attempt in {1..30}; do
      if mongo 'quit(db.hello().isWritablePrimary ? 0 : 1)'; then break; fi
      sleep 2
    done
    mongo 'const h=db.hello(); const names=db.adminCommand({listDatabases:1,nameOnly:true}).databases.map(x=>x.name); quit(h.setName==="reporting" && h.isWritablePrimary && names.every(n=>["admin","config","local"].includes(n)) ? 0 : 1)'
    export REPORTING_TEST_MONGO_URI='mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true'
    export TRACKER_AUDIT_TEST_MONGO_URI='mongodb://127.0.0.1:27017/tracker_audit_test_reporting_ci?directConnection=true'
    cd server
    node --test --test-reporter=tap --test-concurrency=1 \
      config/mongoConnection.test.js \
      services/reportingOutbox.test.js services/reportingOutbox.integration.test.js \
      services/retainedVehiclePlayback.test.js services/truckoomHistoryService.test.js \
      services/matterDeliveryInsert.test.js services/truckoomVisitSync.test.js services/truckoomVisitRules.test.js \
      services/truckoomLiveData.test.js services/vehicleLocationCapture.test.js observability/activityTrackerVisit.test.js \
      routes/dispatcherFleet.integration.test.js services/deliveryHistory.test.js services/deliveryHistory.integration.test.js \
      services/bagMovementStore.test.js utils/businessDate.test.js routes/deliveryChangeDates.test.js routes/timeEdit.test.js services/deliveryTimingHistory.test.js \
      routes/dispatcherAssignment.test.js routes/dispatcherHandovers.test.js services/routeOptimizationService.test.js \
      services/driverScheduleVisibility.test.js services/collectionCompletion.test.js \
      services/deliveryOrder.test.js services/deliveryCompletionFailure.test.js services/fleetProofReceipt.test.js \
      routes/trackerEvidence.test.js routes/truckoomTwoPins.test.js routes/drivers.vehicles.test.js \
      services/vehicleLocationCaptureStore.test.js services/driverLocationIngest.test.js \
      services/deliveryPhotoUpload.test.js services/deliveryPhotoUpload.transport.test.js services/driverBagRouteReview.test.js \
      services/matterMcp.test.js services/matterMcpOAuth.test.js \
      services/customerServiceHistoryWorkbook.test.js services/customerServiceHistorySeeds.test.js \
      services/driverSync.integration.test.js services/driverCollectionSubmission.test.js services/collectionPickup.test.js \
      routes/driverLocationFreshness.test.js routes/bagOperations.test.js | tee "$results/server.tap"
    require_complete_server_tests
    ;;
  client)
    cd client
    node --test scripts/verifySockjsDriver.cjs
    node --test scripts/verifyClientLeafDependencies.cjs
    CI=true TZ=America/Los_Angeles REACT_APP_DISPATCH_FLEET_ENABLED=1 npm test -- \
      --watchAll=false --runInBand --json --outputFile="$results/jest.json" --runTestsByPath \
      src/pages/DispatcherWorkspace.test.js src/components/drivers/EditDriverModal.test.js \
      src/components/deliveries/TrackerVisitCard.test.js src/components/deliveries/DeliveryDetailModal.test.js \
      src/utils/deliveryWindow.test.js src/utils/businessTime.test.js src/utils/deliveryTimingModel.test.js \
      src/store/slices/deliverySlice.test.js src/utils/offlineSync.test.js src/utils/saveDeliveryAssignment.test.js src/utils/saveRoutePlan.test.js \
      src/utils/driverCollectionPresentation.test.js src/store/slices/driverMobileSlice.visibility.test.js \
      src/pages/Collections.test.js src/pages/LiveTracking.test.js src/pages/Deliveries.driverVehicle.test.js \
      src/pages/BagOperations.test.js src/utils/driverLocationEvidence.test.js \
      src/pages/Deliveries.matterImport.test.js src/pages/DeliveryFiltersActivity.test.js src/components/CustomControlsActivity.test.js \
      src/pages/MenuManagement.test.js src/pages/YellowblockApp.workbook.test.js
    node -e 'const r=require(process.argv[1]); console.log(`Client tests: ${r.numPassedTests} passed, ${r.numFailedTests} failed, ${r.numPendingTests} skipped, ${r.numTodoTests} todo`); if (!r.success || !r.numTotalTests || r.numPassedTests !== r.numTotalTests || r.numPassedTestSuites !== r.numTotalTestSuites) process.exitCode=1' "$results/jest.json" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
    ;;
  *) echo "Usage: bash .github/scripts/delivery-evidence-checks.sh identity|server|client" >&2; exit 2 ;;
esac
