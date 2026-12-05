Feature: Query stored sharpness timelines

  Background:
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    And the recording "harbor-morning.mp4" has a stored sharpness analysis of 5 samples

  Scenario: Paging through a stored sharpness timeline
    When I run the archive command "sharpness harbor-morning.mp4 --limit 2 --json"
    Then the sharpness timeline shows 2 of 5 samples

  Scenario: Streaming the full sharpness timeline as NDJSON
    When I run the archive command "sharpness harbor-morning.mp4 --ndjson"
    Then standard output contains 5 NDJSON sharpness samples

  Scenario: Writing the sharpness timeline to a file
    When I run the archive command "sharpness harbor-morning.mp4 --out timeline.ndjson"
    Then the file "timeline.ndjson" contains 5 NDJSON sharpness samples

  Scenario: An existing sharpness export file is not overwritten
    Given a file named "timeline.ndjson" already exists
    When I run the archive command "sharpness harbor-morning.mp4 --out timeline.ndjson"
    Then the command fails with the error "refusing to overwrite existing sharpness export file: timeline.ndjson"
    And nothing is written to standard output
