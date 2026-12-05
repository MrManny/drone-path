Feature: Choose the interface language

  Background:
    Given Drone Path Desktop has no watched folders configured
    And my system language is English

  Scenario Outline: Switching the interface language applies immediately and persists
    Given the interface language is set to "<initial>"
    And I launch Drone Path Desktop
    When I open Settings and choose "<choice>" as the language
    Then the menu bar shows "<file>" and "<view>"
    When I relaunch Drone Path Desktop
    Then the menu bar shows "<file>" and "<view>"
    And Settings shows "<saved>" as the language

    Examples:
      | initial | choice        | file  | view    | saved          |
      | English | Deutsch       | Datei | Ansicht | Deutsch        |
      | Deutsch | Systemsprache | File  | View    | System default |

  Scenario: A language that cannot be saved leaves the interface unchanged
    Given I launch Drone Path Desktop
    And Drone Path Desktop can no longer save its settings
    When I open Settings and choose "Deutsch" as the language
    Then the "Settings" dialog shows "The language setting could not be saved. Try again."
    And the menu bar shows "File" and "View"
    And Settings shows "English" as the language
