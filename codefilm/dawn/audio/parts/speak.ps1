$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$items = ConvertFrom-Json @'
[{"index": 0, "text": "同一套引擎，换一份 manifest", "at": 1.8, "until": 4.2, "out": "D:\\projects\\FunctionForge-Video\\codefilm\\dawn\\audio\\parts\\line_0.raw.wav", "rate": 5, "duration": 2.316}, {"index": 1, "text": "片子是数据，不是代码", "at": 6.6, "until": 9.2, "out": "D:\\projects\\FunctionForge-Video\\codefilm\\dawn\\audio\\parts\\line_1.raw.wav", "rate": 5, "duration": 1.891}]
'@
foreach ($item in $items) {
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $synth.SelectVoice('Microsoft Huihui Desktop')
  $synth.Rate = [int]$item.rate
  $synth.Volume = 100
  $synth.SetOutputToWaveFile($item.out)
  $synth.Speak($item.text)
  $synth.SetOutputToNull()
  $synth.Dispose()
}
