/** The words that tell the language of a sentence (`reading.ts`). All are written small. */
const words = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/));

/** Small words of German alone. Words of both (in, an, was, war, will, also, so, am, hat, man, her, die, bin, dir, ins) tell nothing. */
export const GERMAN_ONLY = words(`
  der das den dem des ein eine einen einem einer eines und oder aber nicht kein keine keinen ich du er wir ihr mich mir dich uns euch
  mit auf für von vom zu zum zur aus bei beim nach vor über unter durch gegen ohne um bis seit ist sind bist wird werden wurde wurden habe haben hast hatte
  kann kannst soll sollte sollen muss müssen darf möchte es sie sich im auch noch nur schon sehr mehr hier dort dann danach jetzt heute morgen gestern wann wie wo wer
  warum weil dass wenn als ob ja nein gerne genau fertig erledigt bitte danke dank vielen leider alles klar dazu davon daran daraus mal zwei drei vier fünf sechs sieben acht neun zehn
  erstens zweitens drittens dein deine deinen mein meine meinen sein seine diese dieser dieses jeder jede uhr klingt verstanden später jahr`);

export const ENGLISH_ONLY = words(`
  the and or but not no yes is are be been being i you he she we they it its this that these those my your his their our
  with without for from of to on at by about into after before since until than then if when where why how what which who there here
  have has had do does did can could should would shall must may let me us them some any every each still else only just very more most
  two three four five six seven eight nine ten first second done okay sure fine good got get nothing everything something please thanks nice saved passed failed denied found
  open click wait write send search restart merge remember step question`);

/** English words that stand in German sentences. Where a word is also a German one, it is left out. It grows with what is heard. */
export const ENGLISH_IN_GERMAN = words(`
  account alert api approve archive asset audit auth
  backend backlog backup badge banner batch benchmark binary blocker board body bookmark boolean branch branches breaking breakpoint buffer bug bugfix build builder bundle bundler button
  cache callback canvas card change changelog changes check checkbox checklist checkout chunk class cleanup client clipboard cluster codebase column command comment commit compiler component
  console container content context controller cookie copy coverage crash create cursor custom
  daemon dark dashboard data database dataset deadline debug debugger default delete dependencies dependency deploy deployment design desktop developer device diff directory docs domain draft drag drop dropdown
  edit embed endpoint engine entry environment epic error event executable extension
  fallback feature feedback fetch field file fix fixture flag flow folder footer fork framework frontend
  gateway grid guard guide handler hash header highlight hook hotfix hotkey hover
  import inbox indent inline input insert install instance interface invoice issue item job join
  kernel key keyboard label language latency launcher layout leak legacy library license linter listener loader log logfile login logout loop
  mail manager markdown markup match meeting memory merge message metadata middleware milestone mobile mock mount
  native network node notebook notification onboarding outlook output overflow overhead overlay override owner
  package pane panel parser password paste patch path payload permission pipe pipeline pixel placeholder playground plugin pointer policy popup preview process product prompt property provider proxy pull push
  query queue readme rebase record recorder redesign redirect refactoring regex registry release reload remote render renderer repo report repositories repository request reset resize resource response retry review reviewer
  roadmap rollback root router row rule run runner runtime
  sample sandbox save scan schedule scheduler scope screen screenshot script scroll scrollbar section security selector server service session settings setup shell shortcut sidebar size skill slider slot snapshot snippet
  socket source space spec split sprint stack standup stash state storage store stream string style stylesheet subagent submit suite support switch sync
  tab tag target task taskbar team template tenant terminal test theme thread threshold ticket timeout title toast toggle token tool toolbar tooltip topic trace tracker trigger type typecheck typo
  undo unit update upgrade upload user username utility
  validation value variable vault vendor view viewer viewport visual voice warning watcher web webhook website widget width wizard workaround workbench worker workflow workload workspace worktree wrapper`);

/** Of these the German voice is right by itself: they are German words by now. */
export const AT_HOME = words('app chat code link mail name team test version web website window windows');
